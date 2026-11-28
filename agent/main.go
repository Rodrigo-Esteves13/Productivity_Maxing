// pmaxing-agent (v2): local agent that blocks apps and sites based on the
// pending tasks in the Productivity Maxing app. Since Phase 5.1, the trigger
// rules and block lists no longer live in a local file: they are
// managed on the site's /agent page and the agent fetches them from
// GET /agent/config on every polling cycle.
//
// The API key used to authenticate arrives from one of three sources, in order of
// priority (see internal/config): 1) appended to the end of the .exe itself
// by the download button on /agent (self-extracting, zero setup);
// 2) PMAXING_API_KEY in the environment via "-set-key"; 3) manual config.json.
//
// The distribution binary is compiled with -ldflags="-H=windowsgui" (see
// README), which means it runs WITHOUT a console window when
// opened by double-click, designed to run in the background. Logs
// go to %AppData%\PMaxingAgent\agent.log in that mode. Use -debug to
// force a visible console with real-time logs (useful for testing).
//
// The embedded manifest (see resources/app.manifest) requests administrator
// elevation automatically on startup, so there is no need to "Run
// as administrator" by hand.
package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"pmaxing-agent/internal/apiclient"
	"pmaxing-agent/internal/blocker"
	"pmaxing-agent/internal/config"
	"pmaxing-agent/internal/rules"
	"pmaxing-agent/internal/singleinstance"
	"pmaxing-agent/internal/tray"
	"pmaxing-agent/internal/winconsole"
)

func main() {
	configPath := flag.String("config", "config.json", "path to the local config file (only used if PMAXING_API_KEY is not set)")
	setKey := flag.String("set-key", "", "persist PMAXING_API_KEY permanently (setx) and exit - no config.json needed after this")
	debug := flag.Bool("debug", false, "force a visible console with live logs, instead of running in the background with file logs")
	flag.Parse()

	if *setKey != "" {
		cmd := exec.Command("setx", "PMAXING_API_KEY", *setKey)
		if err := cmd.Run(); err != nil {
			log.Fatalf("error saving environment variable: %v", err)
		}
		log.Println("API key saved to PMAXING_API_KEY. Close and reopen the terminal, then just run \"pmaxing-agent.exe\" (without -set-key).")
		return
	}

	closeLog := setupLogging(*debug)
	defer closeLog()

	cfg, err := config.Load(*configPath)
	if err != nil {
		fatalVisible("error loading configuration: %v", err)
	}

	// Must be acquired before any hosts.New()/hosts.Apply().
	// See internal/singleinstance for the concrete race this prevents.
	releaseInstance, alreadyRunning, err := singleinstance.Acquire()
	if err != nil {
		log.Printf("warning: could not check for another running instance: %v (continuing anyway)", err)
	}
	if alreadyRunning {
		fatalVisible("another instance of pmaxing-agent is already running - check the tray icon or Task Manager")
	}
	defer releaseInstance()

	client := apiclient.New(cfg.API)
	hosts := blocker.New()
	procs := blocker.NewProcessBlocker()

	// Ctrl+C / process kill: we remove the domain block before
	// exiting, so the hosts file is never left blocked if the agent is
	// closed on purpose.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	log.Printf("pmaxing-agent starting up - fetching configuration from %s/agent/config", cfg.API.BaseURL)

	agent := &agentState{
		cfg:          cfg,
		client:       client,
		hosts:        hosts,
		procs:        procs,
		pollInterval: cfg.API.BootstrapPollInterval(),
	}

	// tray.Run blocks (on Windows, it owns the OS message loop; see
	// internal/tray/tray_windows.go) until Exit is chosen from the tray
	// menu or agent.run(ctx) returns on its own (Ctrl+C, SIGTERM, a
	// Windows logoff) and calls tray.Quit() itself. Either way, OnExit
	// below always runs exactly once before the process exits - this is
	// the same hosts.Remove() cleanup that used to run unconditionally
	// at the end of main() before the tray existed.
	tray.Run(tray.Config{
		LogPath:   agentLogPath(),
		GetStatus: agent.trayStatus,
		OnReady:   func() { agent.run(ctx) },
		OnExit: func() {
			log.Println("shutting down - removing domain block from hosts file...")
			if err := hosts.Remove(); err != nil {
				log.Printf("warning: could not clean up hosts file on exit: %v", err)
			}
			log.Println("agent stopped.")
		},
	})
}

// agentLogDir returns %AppData%\PMaxingAgent (or the OS equivalent),
// creating the directory if needed. Shared by setupLogging (which
// writes agent.log inside it) and by agentLogPath (which gives the same
// path to the tray for "Open logs"), so the two parts can never
// diverge on where the file lives.
func agentLogDir() (string, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	logDir := filepath.Join(dir, "PMaxingAgent")
	if err := os.MkdirAll(logDir, 0o755); err != nil {
		return "", err
	}
	return logDir, nil
}

// agentLogPath returns the full path to agent.log, used by the
// tray's "Open logs". Note: in -debug this file receives no logs
// (they go to the console, see setupLogging). It may not exist yet or may
// be outdated; the tray handles that case (see openLogs in
// internal/tray/tray_windows.go).
func agentLogPath() string {
	dir, err := agentLogDir()
	if err != nil {
		return "agent.log"
	}
	return filepath.Join(dir, "agent.log")
}

// setupLogging decides where the logs go. In -debug, it allocates a
// new console and keeps the logs there (real time, as before). Otherwise,
// it redirects to a file in %AppData%\PMaxingAgent,
// needed because the "windowsgui" binary has no console to
// write to when opened by double-click. Returns a cleanup
// function to close the log file at the end.
func setupLogging(debug bool) (closeLog func()) {
	if debug {
		winconsole.AllocDebugConsole()
		return func() {}
	}

	logDir, err := agentLogDir()
	if err != nil {
		// No console and unable to write the log: there is nowhere to
		// warn the user. Carry on anyway (the logs will
		// simply be lost), the agent remains functional.
		return func() {}
	}

	logPath := filepath.Join(logDir, "agent.log")
	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return func() {}
	}
	log.SetOutput(f)
	return func() { f.Close() }
}

// fatalVisible shows a fatal startup error in a way that is guaranteed to be
// visible to the user, regardless of whether the process was
// launched by double-click (no console) or from an already open
// terminal (with an inherited console). This avoids the worst scenario: the agent
// failing silently on the very first start, without the user
// understanding why (e.g. has not generated/saved the API key yet).
func fatalVisible(format string, args ...any) {
	winconsole.AllocDebugConsole()
	msg := fmt.Sprintf(format, args...)
	fmt.Println("ERROR:", msg)
	fmt.Println()
	fmt.Println("Generate an API key and set up the agent on the /agent page of the site.")
	fmt.Println("Press Enter to exit.")
	bufio.NewReader(os.Stdin).ReadString('\n')
	os.Exit(1)
}

// agentState gathers everything the main loop needs to keep between
// cycles: the last known remote configuration (to survive
// occasional network failures) and the last blocking decision made.
type agentState struct {
	cfg    *config.Config
	client *apiclient.Client
	hosts  *blocker.HostsBlocker
	procs  *blocker.ProcessBlocker

	pollInterval time.Duration

	// mu guards every field below it. Before the tray existed, these
	// were only ever touched by run()/tick() on a single goroutine; now
	// trayStatus() also reads them, from the tray's own goroutine (see
	// internal/tray/tray_windows.go), so they need a lock.
	mu                sync.RWMutex
	lastRemoteConfig  *apiclient.AgentConfig
	lastDecision      rules.Decision
	lastPollAt        time.Time
	warnedNoElevation bool
}

// trayStatus builds the read-only snapshot the tray icon shows (tooltip
// text and the "View status" dialog). Safe to call concurrently with
// run()/tick() from another goroutine.
func (a *agentState) trayStatus() tray.Status {
	a.mu.RLock()
	defer a.mu.RUnlock()
	return tray.Status{
		Configured: a.lastRemoteConfig != nil && a.lastRemoteConfig.IsConfigured,
		Blocking:   a.lastDecision.ShouldBlock,
		LastReason: a.lastDecision.Reason,
		LastPollAt: a.lastPollAt,
	}
}

func (a *agentState) run(ctx context.Context) {
	ticker := time.NewTicker(a.pollInterval)
	defer ticker.Stop()

	a.tick(ctx)

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			a.tick(ctx)
			// The configuration may have changed pollIntervalSeconds on the
			// /agent page. We adjust the ticker so the next cycle
			// already honors it, without needing to restart the agent.
			a.mu.RLock()
			remote := a.lastRemoteConfig
			a.mu.RUnlock()
			if remote != nil {
				want := time.Duration(remote.PollIntervalSeconds) * time.Second
				if want > 0 && want != a.pollInterval {
					log.Printf("polling interval updated: %s -> %s", a.pollInterval, want)
					a.pollInterval = want
					ticker.Reset(want)
				}
			}
		}
	}
}

func (a *agentState) tick(parentCtx context.Context) {
	ctx, cancel := context.WithTimeout(parentCtx, a.cfg.API.RequestTimeout()+5*time.Second)
	defer cancel()

	a.mu.Lock()
	a.lastPollAt = time.Now()
	previousRemote := a.lastRemoteConfig
	a.mu.Unlock()

	remote, err := a.client.FetchAgentConfig(ctx)
	if err != nil {
		log.Printf("error fetching remote configuration: %v", err)
		if errors.Is(err, apiclient.ErrUnauthorized) {
			var blocking apiclient.BlockingConfig
			if previousRemote != nil {
				blocking = previousRemote.Blocking
			}
			a.stopForRevokedKey(blocking)
			return
		}
		if previousRemote == nil {
			log.Println("no known configuration yet - waiting for next cycle")
			return
		}
		remote = previousRemote
		log.Printf("using last known remote configuration (failMode=%s)", remote.Blocking.FailMode)
	} else {
		a.mu.Lock()
		a.lastRemoteConfig = remote
		a.mu.Unlock()
	}

	if !remote.IsConfigured {
		log.Println("no configuration saved yet on the /agent page - nothing to do")
		return
	}

	a.mu.RLock()
	previousDecision := a.lastDecision
	a.mu.RUnlock()

	decision, err := a.decide(ctx, remote.TriggerRules)
	if err != nil {
		log.Printf("error fetching tasks: %v", err)
		if errors.Is(err, apiclient.ErrUnauthorized) {
			a.stopForRevokedKey(remote.Blocking)
			return
		}
		switch remote.Blocking.FailMode {
		case apiclient.FailOpen:
			decision = rules.Decision{ShouldBlock: false, Reason: "tasks API unreachable, failMode=OPEN"}
			a.mu.Lock()
			a.lastDecision = decision
			a.mu.Unlock()
		default: // FailClosed
			// A real bug that happened here: saving the already annotated version
			// back into a.lastDecision made the "(kept: ...)" suffix
			// accumulate without limit on every cycle in which the API
			// stayed down (a Reason with hundreds of copies of the
			// same repeated suffix, see history). buildKeptDecision
			// always starts from previousDecision (read under lock above,
			// before this call). a.lastDecision is NEVER reassigned
			// in this branch on purpose, so the suffix is always
			// appended to the last known "clean" reason, never to the
			// already annotated version from the previous cycle.
			decision = buildKeptDecision(previousDecision)
		}
	} else {
		a.mu.Lock()
		a.lastDecision = decision
		a.mu.Unlock()
	}

	log.Printf("decision: block=%v (%s)", decision.ShouldBlock, decision.Reason)
	a.applyDecision(remote.Blocking, decision)
}

// revokedKeyDecision: key revoked/deleted (401). Unlike an API being
// down, this does not resolve on its own, so the agent unblocks and says
// why in the tray ("View status") instead of keeping the last block
// forever (E-13).
func revokedKeyDecision() rules.Decision {
	return rules.Decision{
		ShouldBlock: false,
		Reason:      "API key invalid or revoked - download the agent again from the /agent page",
	}
}

func (a *agentState) stopForRevokedKey(blocking apiclient.BlockingConfig) {
	decision := revokedKeyDecision()
	a.mu.Lock()
	a.lastDecision = decision
	a.mu.Unlock()
	log.Printf("decision: block=%v (%s)", decision.ShouldBlock, decision.Reason)
	a.applyDecision(blocking, decision)
}

// buildKeptDecision builds the Decision used when the tasks API is
// unreachable and failMode=CLOSED (keeps the last known block
// state instead of blindly unblocking). `last` must always be the
// last genuine Decision (from a successful call to decide()),
// never one already annotated by a previous call to this function, or the
// "(kept: ...)" suffix accumulates without limit on every cycle (see comment
// in tick()).
func buildKeptDecision(last rules.Decision) rules.Decision {
	base := last.Reason
	if base == "" {
		base = "no previous decision known yet"
	}
	return rules.Decision{
		ShouldBlock: last.ShouldBlock,
		Reason:      base + " (kept: API unreachable, failMode=CLOSED)",
	}
}

func (a *agentState) decide(ctx context.Context, triggerRules apiclient.TriggerRules) (rules.Decision, error) {
	today, err := a.client.TasksToday(ctx)
	if err != nil {
		return rules.Decision{}, err
	}
	overdue, err := a.client.TasksOverdueCheckins(ctx)
	if err != nil {
		return rules.Decision{}, err
	}

	snap := rules.Snapshot{Today: today, OverdueCheckins: overdue}

	if rules.NeedsAllTasks(triggerRules) {
		all, err := a.client.TasksAll(ctx)
		if err != nil {
			return rules.Decision{}, err
		}
		snap.All = all
	}

	if rules.NeedsFocusState(triggerRules) {
		active, err := a.client.FocusActive(ctx)
		if err != nil {
			return rules.Decision{}, err
		}
		snap.FocusActive = active
	}

	return rules.Evaluate(triggerRules, snap), nil
}

func (a *agentState) applyDecision(blocking apiclient.BlockingConfig, decision rules.Decision) {
	if len(blocking.Domains) > 0 {
		if !blocker.IsElevated() {
			if !a.warnedNoElevation {
				log.Println("warning: domains are configured but the agent is not running as administrator - site blocking disabled until you restart as admin")
				a.warnedNoElevation = true
			}
		} else {
			a.warnedNoElevation = false
			if decision.ShouldBlock {
				if err := a.hosts.Apply(blocking.Domains); err != nil {
					log.Printf("error applying domain block: %v", err)
				} else {
					log.Printf("domains blocked: %v", blocking.Domains)
				}
			} else if err := a.hosts.Remove(); err != nil {
				log.Printf("error removing domain block: %v", err)
			}
		}
	} else if err := a.hosts.Remove(); err != nil {
		log.Printf("error clearing domain block: %v", err)
	}

	if decision.ShouldBlock && len(blocking.Processes) > 0 {
		killed, err := a.procs.Enforce(blocking.Processes)
		if err != nil {
			log.Printf("error applying process block: %v", err)
		} else if len(killed) > 0 {
			log.Printf("processes terminated: %v", killed)
		}
	}
}
