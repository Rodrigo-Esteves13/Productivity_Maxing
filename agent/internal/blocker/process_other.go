//go:build !windows

package blocker

// ProcessBlocker on non-Windows systems is a stub that does nothing.
// It exists only so the project compiles during development outside
// Windows. The final distribution is always the Windows binary.
type ProcessBlocker struct{}

func NewProcessBlocker() *ProcessBlocker { return &ProcessBlocker{} }

func (p *ProcessBlocker) Enforce(processNames []string) ([]string, error) {
	return nil, nil
}
