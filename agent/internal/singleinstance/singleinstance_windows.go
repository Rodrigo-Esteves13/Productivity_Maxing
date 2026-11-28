//go:build windows

// Package singleinstance prevents two agent instances from running at the
// same time on the same machine. Without this, two instances would run
// readWithoutManagedBlock + writeAtomic (see internal/blocker/hosts.go)
// in parallel, with no coordination between them: one could read the
// hosts file, the other overwrite it, and the first then write
// based on an outdated version, wiping the second one's change
// or leaving the managed block inconsistent. This can easily happen
// in practice: accidental double-click on the .exe while the
// first instance is still starting up, or a Task Scheduler
// entry ("At log on") firing at the same time the user had
// already opened the agent manually.
package singleinstance

import (
	"fmt"
	"syscall"
	"unsafe"
)

const mutexName = `Global\PMaxingAgentSingleInstance`

const errorAlreadyExists = 183 // ERROR_ALREADY_EXISTS

var (
	kernel32         = syscall.NewLazyDLL("kernel32.dll")
	procCreateMutexW = kernel32.NewProc("CreateMutexW")
	procReleaseMutex = kernel32.NewProc("ReleaseMutex")
	procCloseHandle  = kernel32.NewProc("CloseHandle")
)

// Acquire tries to obtain the exclusive "single instance only" lock via a
// named Windows mutex. "Global\" in the name (instead of "Local\") is
// important: the agent typically runs elevated from the Task
// Scheduler at logon, but can also be started manually by a
// user. Without the Global prefix, each session would see its own
// mutex and two instances in different sessions would not see each
// other.
//
// Returns:
//   - release: call (via defer) when the agent exits, to
//     release the lock. Never nil.
//   - alreadyRunning: true if another live instance was already holding the
//     lock. The caller must exit without touching the hosts file or
//     process blocking.
//   - err: only for unexpected failures of Windows itself when creating the
//     mutex (not for "there is already another instance", which is
//     alreadyRunning=true, err=nil).
func Acquire() (release func(), alreadyRunning bool, err error) {
	namePtr, convErr := syscall.UTF16PtrFromString(mutexName)
	if convErr != nil {
		return func() {}, false, fmt.Errorf("could not encode mutex name: %w", convErr)
	}

	handle, _, callErr := procCreateMutexW.Call(0, 0, uintptr(unsafe.Pointer(namePtr)))
	if handle == 0 {
		return func() {}, false, fmt.Errorf("CreateMutexW failed: %w", callErr)
	}

	// CreateMutexW still returns a valid handle when the mutex already
	// existed. GetLastError() is what distinguishes "created now" from "already
	// existed and I only opened a reference to it". syscall.Call() already
	// returns that last system error in callErr (via
	// GetLastError right after the call), so we compare the
	// Windows error code, not callErr == nil.
	if errno, ok := callErr.(syscall.Errno); ok && errno == errorAlreadyExists {
		procCloseHandle.Call(handle)
		return func() {}, true, nil
	}

	release = func() {
		procReleaseMutex.Call(handle)
		procCloseHandle.Call(handle)
	}
	return release, false, nil
}
