//go:build windows

// Package winconsole handles the Windows console when the binary is
// compiled with -ldflags="-H=windowsgui" (see README/Makefile). In that
// mode the process starts without any console window, which is what we
// want for running in the background, but it also means there is nowhere
// for the logs to show up. In -debug mode, we allocate a new console
// by hand via AllocConsole (native Windows API, no dependencies) so
// you can see the logs in real time as before.
package winconsole

import (
	"os"
	"syscall"
)

var (
	kernel32         = syscall.NewLazyDLL("kernel32.dll")
	procAllocConsole = kernel32.NewProc("AllocConsole")
)

// AllocDebugConsole creates a new console and attaches stdout/stderr to it.
// Called only when the agent starts with -debug. In normal mode
// (windowsgui) there is no console at all, and logs go only to the file.
func AllocDebugConsole() {
	procAllocConsole.Call()

	// AllocConsole on its own does not redirect Go's file descriptors
	// to the new console: we have to open CONOUT$ explicitly and
	// point os.Stdout/os.Stderr there.
	if conout, err := os.OpenFile("CONOUT$", os.O_RDWR, 0); err == nil {
		os.Stdout = conout
		os.Stderr = conout
	}
}
