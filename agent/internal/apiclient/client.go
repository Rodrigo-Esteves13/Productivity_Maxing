// Package apiclient wraps the HTTP requests to the Productivity
// Maxing API. It uses only net/http from the standard library. The backend already
// exposes everything we need via plain JSON, so there is no need for any
// third-party library here.
package apiclient

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"pmaxing-agent/internal/config"
)

// ErrUnauthorized marks a 401 from the API (key revoked or deleted). main.go
// distinguishes it from a network failure: with a dead key it makes no sense to keep
// the last block forever (E-13).
var ErrUnauthorized = errors.New("invalid or revoked API key")

// Area mirrors the Area object as it comes embedded in each Task
// (TASK_INCLUDE includes the full "area" relation in the backend).
type Area struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	ColorHex string `json:"colorHex"`
}

// Task mirrors the exact shape of the JSON returned by TasksService.toResponse()
// in the backend: the internal fields taskTypeId/academicTypeId are replaced
// by "type" (string key) and "academicType" (string key or null).
type Task struct {
	ID                    string         `json:"id"`
	UserID                string         `json:"userId"`
	AreaID                string         `json:"areaId"`
	Title                 string         `json:"title"`
	Date                  time.Time      `json:"date"`
	Topics                *string        `json:"topics"`
	WeightPercentage      *float64       `json:"weightPercentage"`
	Difficulty            Difficulty     `json:"difficulty"`
	ProgressStatus        ProgressStatus `json:"progressStatus"`
	DateCertainty         DateCertainty  `json:"dateCertainty"`
	IsBlocked             bool           `json:"isBlocked"`
	ReferenceLink         *string        `json:"referenceLink"`
	TargetGrade           *float64       `json:"targetGrade"`
	RealGrade             *float64       `json:"realGrade"`
	CompletedAt           *time.Time     `json:"completedAt"`
	LastOverdueCheckAt    *time.Time     `json:"lastOverdueCheckAt"`
	GoogleCalendarEventID *string        `json:"googleCalendarEventId"`
	CalendarDurationMins  *int           `json:"calendarDurationMinutes"`
	CreatedAt             time.Time      `json:"createdAt"`
	Type                  string         `json:"type"`
	AcademicType          *string        `json:"academicType"`
	Area                  Area           `json:"area"`
}

// Client talks to the API using x-api-key authentication (see
// ApiKeyStrategy in the backend: JwtOrApiKeyAuthGuard accepts this header as
// an alternative to the normal JWT cookie).
type Client struct {
	baseURL string
	apiKey  string
	http    *http.Client
}

// New creates a Client from the configuration loaded from config.json.
func New(cfg config.APIConfig) *Client {
	return &Client{
		baseURL: cfg.BaseURL,
		apiKey:  cfg.APIKey,
		http: &http.Client{
			Timeout: cfg.RequestTimeout(),
		},
	}
}

// TasksToday chama GET /tasks/today.
func (c *Client) TasksToday(ctx context.Context) ([]Task, error) {
	return c.getTasks(ctx, "/tasks/today")
}

// TasksOverdueCheckins chama GET /tasks/overdue-checkins.
func (c *Client) TasksOverdueCheckins(ctx context.Context) ([]Task, error) {
	return c.getTasks(ctx, "/tasks/overdue-checkins")
}

// GET /tasks pagination: the backend's array mode is limited to 1000
// rows (header x-result-truncated) and drops the most recent ones, so
// TasksAll follows cursor pagination.
const (
	tasksPageLimit = 200
	tasksMaxPages  = 100
)

// errCursorRejected marks a 400 on a page with a cursor (expired or
// invalid cursor). TasksAll restarts once from page 1.
var errCursorRejected = errors.New("cursor rejected by API")

type tasksPage struct {
	Items      []Task  `json:"items"`
	NextCursor *string `json:"nextCursor"`
}

// TasksAll calls GET /tasks?paginated=true&limit=200 and follows nextCursor until
// it is null, returning all of the account's tasks (past, today and future).
// Limits: at most tasksMaxPages pages; duplicate ids across pages are
// ignored; a 400 on a page with a cursor restarts from page 1 only once.
// If the server responds with a plain array (old backend), that array is
// the complete result. Only called when the HasOverdueTasks trigger rule
// is active, because there is no more specific endpoint.
func (c *Client) TasksAll(ctx context.Context) ([]Task, error) {
	tasks, err := c.tasksAllOnce(ctx)
	if errors.Is(err, errCursorRejected) {
		tasks, err = c.tasksAllOnce(ctx)
	}
	if errors.Is(err, errCursorRejected) {
		return nil, fmt.Errorf("GET /tasks: cursor rejected again after restart: %w", err)
	}
	return tasks, err
}

func (c *Client) tasksAllOnce(ctx context.Context) ([]Task, error) {
	var out []Task
	seen := make(map[string]struct{})
	cursor := ""
	for page := 0; page < tasksMaxPages; page++ {
		q := url.Values{}
		q.Set("paginated", "true")
		q.Set("limit", strconv.Itoa(tasksPageLimit))
		if cursor != "" {
			q.Set("cursor", cursor)
		}
		status, body, err := c.doGet(ctx, "/tasks?"+q.Encode())
		if err != nil {
			return nil, err
		}
		if status == http.StatusBadRequest && cursor != "" {
			return nil, errCursorRejected
		}
		if err := statusError("/tasks", status, body); err != nil {
			return nil, err
		}

		trimmed := bytes.TrimSpace(body)
		if len(trimmed) > 0 && trimmed[0] == '[' {
			// Backend antigo: array simples = resultado completo.
			var arr []Task
			if err := json.Unmarshal(trimmed, &arr); err != nil {
				return nil, fmt.Errorf("error parsing JSON from /tasks: %w", err)
			}
			return appendUnique(out, seen, arr), nil
		}

		var env tasksPage
		if err := json.Unmarshal(trimmed, &env); err != nil {
			return nil, fmt.Errorf("error parsing JSON from /tasks: %w", err)
		}
		out = appendUnique(out, seen, env.Items)
		if env.NextCursor == nil || *env.NextCursor == "" {
			return out, nil
		}
		cursor = *env.NextCursor
	}
	return nil, fmt.Errorf("GET /tasks: more than %d pages, aborting", tasksMaxPages)
}

func appendUnique(out []Task, seen map[string]struct{}, items []Task) []Task {
	for _, t := range items {
		if _, dup := seen[t.ID]; dup {
			continue
		}
		seen[t.ID] = struct{}{}
		out = append(out, t)
	}
	return out
}

// doGet performs the authenticated GET and returns status + body.
func (c *Client) doGet(ctx context.Context, path string) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return 0, nil, fmt.Errorf("error building request for %s: %w", path, err)
	}
	req.Header.Set("x-api-key", c.apiKey)
	req.Header.Set("Accept", "application/json")

	resp, err := c.http.Do(req)
	if err != nil {
		return 0, nil, fmt.Errorf("network error calling %s: %w", path, err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return 0, nil, fmt.Errorf("error reading response from %s: %w", path, err)
	}
	return resp.StatusCode, body, nil
}

func statusError(path string, status int, body []byte) error {
	if status == http.StatusUnauthorized {
		return fmt.Errorf("%w (401 on %s) - generate a new one on the /agent page of the site", ErrUnauthorized, path)
	}
	if status != http.StatusOK {
		return fmt.Errorf("unexpected response from %s: %d %s", path, status, string(body))
	}
	return nil
}

func (c *Client) getTasks(ctx context.Context, path string) ([]Task, error) {
	status, body, err := c.doGet(ctx, path)
	if err != nil {
		return nil, err
	}
	if err := statusError(path, status, body); err != nil {
		return nil, err
	}

	var tasks []Task
	if err := json.Unmarshal(body, &tasks); err != nil {
		return nil, fmt.Errorf("error parsing JSON from %s: %w", path, err)
	}

	return tasks, nil
}
