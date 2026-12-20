// Package kernel re-exports the Lichtjahr atomic kernel primitives for Kustos
// so all internal packages share one canonical zero-dependency foundation.
package kernel

import lj "github.com/PlastikBaum/lichtjahr/kernel"

// Typed OS error sentinels and classifier.
var (
	ErrFileInUse         = lj.ErrFileInUse
	ErrPermissionDenied  = lj.ErrPermissionDenied
	ErrPathTooLong       = lj.ErrPathTooLong
	ErrReparsePoint      = lj.ErrReparsePoint
	ErrCrossVolume       = lj.ErrCrossVolume
	ErrBoundaryViolation = lj.ErrBoundaryViolation
	ErrCorrupt           = lj.ErrCorrupt
	ClassifyOSError      = lj.ClassifyOSError
)

// Host-agnostic event streaming and cooperative cancellation.
type (
	EventSink     = lj.EventSink
	FuncEventSink = lj.FuncEventSink
	NoopEventSink = lj.NoopEventSink
	ThrottledSink = lj.ThrottledSink
	CancelHub     = lj.CancelHub
)

var (
	NewThrottledSink = lj.NewThrottledSink
	NewCancelHub     = lj.NewCancelHub
)

// Swappable IO enumeration port and safe filesystem guards.
type (
	DiskWalker      = lj.DiskWalker
	LocalDiskWalker = lj.LocalDiskWalker
	AtomicStore     = lj.AtomicStore
	Journal         = lj.Journal
	PoolOptions     = lj.PoolOptions
	PoolResult      = lj.PoolResult
	PartialReason   = lj.PartialReason
)

var (
	OpenAtomicStore  = lj.OpenAtomicStore
	OpenJournal      = lj.OpenJournal
	ExtendedPath     = lj.ExtendedPath
	EnsureWithin     = lj.EnsureWithin
	EnsureSafeWithin = lj.EnsureSafeWithin
	IsReparsePoint   = lj.IsReparsePoint
	SameVolume       = lj.SameVolume
)
