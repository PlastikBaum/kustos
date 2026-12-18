// Package engine is the future home of scan, rule evaluation, planning and
// execution.
//
// The mandatory flow is:
//
//	scan -> immutable plan -> explicit user confirmation -> execute -> verify -> undo
//
// No destructive operation may bypass a confirmed plan. The foundation build
// only wires preset loading and validation; scanning and execution are not yet
// implemented.
package engine
