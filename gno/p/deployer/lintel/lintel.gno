// Package lintel is the deterministic policy core of the Lintel statute
// engine.
//
// It is a pure package: it holds no state, imports no realm package, reads
// no clock and performs no I/O. Every verdict it produces is a pure function
// of the clause specs and the action context handed to it, so the same inputs
// always yield the same output, in the same order, on every node.
//
// The two realms in this workspace use this package as their single source of
// truth for clause semantics:
//
//	gno.land/r/deployer/lintel     - the customs house: statute, receipts
//	gno.land/r/deployer/treasury   - the vault: funds, agent operations
package lintel

import (
	"strconv"
	"strings"
)

// ClauseKind enumerates the clause types the statute engine understands.
//
// The numeric values are part of the package contract: they are stable, and
// the zero value is deliberately invalid so that a zero-initialised spec is
// never mistaken for a valid clause.
type ClauseKind int

const (
	// ClauseMaxSingleOutflow caps the size of a single outflow.
	ClauseMaxSingleOutflow ClauseKind = iota + 1
	// ClauseRecipientAllowlist restricts which recipients may be paid.
	ClauseRecipientAllowlist
	// ClauseWindowCap caps how many crossings may happen inside a window.
	ClauseWindowCap
	// ClauseCircuitBreaker halts every crossing while the breaker is tripped.
	ClauseCircuitBreaker
	// ClauseReserveFloor keeps a minimum balance inside the vault.
	ClauseReserveFloor
	// ClauseRealmHopAllowlist restricts which realms may cross the gate.
	ClauseRealmHopAllowlist
	// ClauseFunctionBlocklist blocks named functions from being called.
	ClauseFunctionBlocklist
)

// Halt codes. Every refusal carries exactly one of these codes; they are
// part of the public contract and are surfaced verbatim in receipts, in
// audit rows and in panic messages.
const (
	// CodeMaxSingleOutflowExceeded is raised when an outflow is larger than
	// the configured single-outflow cap.
	CodeMaxSingleOutflowExceeded = "MAX_SINGLE_OUTFLOW_EXCEEDED"
	// CodeUnlistedRecipient is raised when a recipient is not allowlisted.
	CodeUnlistedRecipient = "UNLISTED_RECIPIENT"
	// CodeUnauthorizedRealmHop is raised when a realm may not cross the gate.
	CodeUnauthorizedRealmHop = "UNAUTHORIZED_REALM_HOP"
	// CodeWindowCapExceeded is raised when the window cap is reached.
	CodeWindowCapExceeded = "WINDOW_CAP_EXCEEDED"
	// CodeReserveFloorBreach is raised when a crossing would eat into the
	// reserve floor.
	CodeReserveFloorBreach = "RESERVE_FLOOR_BREACH"
	// CodeBlockedFunction is raised when the called function is blocklisted.
	CodeBlockedFunction = "BLOCKED_FUNCTION"
	// CodeCircuitBreakerTripped is raised while the breaker is tripped.
	CodeCircuitBreakerTripped = "CIRCUIT_BREAKER_TRIPPED"
)

// HaltPrefix is the fixed prefix of every halt panic message.
const HaltPrefix = "LINTEL_HALT:"

// Denom is the denomination used by the treasury for vault balances.
const Denom = "ugnot"

// AmountSuffix is the optional suffix accepted by ParseAmount.
const AmountSuffix = "ugnot"

// String returns the canonical name of the clause kind.
func (k ClauseKind) String() string {
	switch k {
	case ClauseMaxSingleOutflow:
		return "MaxSingleOutflow"
	case ClauseRecipientAllowlist:
		return "RecipientAllowlist"
	case ClauseWindowCap:
		return "WindowCap"
	case ClauseCircuitBreaker:
		return "CircuitBreaker"
	case ClauseReserveFloor:
		return "ReserveFloor"
	case ClauseRealmHopAllowlist:
		return "RealmHopAllowlist"
	case ClauseFunctionBlocklist:
		return "FunctionBlocklist"
	default:
		return "Unknown"
	}
}

// ClauseKindNames returns every clause kind name in a stable order.
func ClauseKindNames() []string {
	return []string{
		ClauseMaxSingleOutflow.String(),
		ClauseRecipientAllowlist.String(),
		ClauseWindowCap.String(),
		ClauseCircuitBreaker.String(),
		ClauseReserveFloor.String(),
		ClauseRealmHopAllowlist.String(),
		ClauseFunctionBlocklist.String(),
	}
}

// ParseClauseKind maps a clause kind name to its value. The second return
// value reports whether the name was recognised.
func ParseClauseKind(name string) (ClauseKind, bool) {
	switch name {
	case "MaxSingleOutflow":
		return ClauseMaxSingleOutflow, true
	case "RecipientAllowlist":
		return ClauseRecipientAllowlist, true
	case "WindowCap":
		return ClauseWindowCap, true
	case "CircuitBreaker":
		return ClauseCircuitBreaker, true
	case "ReserveFloor":
		return ClauseReserveFloor, true
	case "RealmHopAllowlist":
		return ClauseRealmHopAllowlist, true
	case "FunctionBlocklist":
		return ClauseFunctionBlocklist, true
	default:
		return 0, false
	}
}

// Code returns the halt code a clause kind raises when it refuses.
func (k ClauseKind) Code() string {
	switch k {
	case ClauseMaxSingleOutflow:
		return CodeMaxSingleOutflowExceeded
	case ClauseRecipientAllowlist:
		return CodeUnlistedRecipient
	case ClauseRealmHopAllowlist:
		return CodeUnauthorizedRealmHop
	case ClauseWindowCap:
		return CodeWindowCapExceeded
	case ClauseReserveFloor:
		return CodeReserveFloorBreach
	case ClauseFunctionBlocklist:
		return CodeBlockedFunction
	case ClauseCircuitBreaker:
		return CodeCircuitBreakerTripped
	default:
		return ""
	}
}

// ClauseSpec is one registered clause of the statute.
//
// The fields carry meaning per kind:
//
//	ClauseMaxSingleOutflow   Amount  - maximum ugnot for one crossing
//	ClauseRecipientAllowlist  Targets - allowlisted recipients
//	ClauseWindowCap          Count   - crossings allowed per window
//	                         Window  - window length in seconds
//	ClauseCircuitBreaker     (no parameters)
//	ClauseReserveFloor       Amount  - minimum balance to keep
//	ClauseRealmHopAllowlist  Targets - realms allowed to cross
//	ClauseFunctionBlocklist  Targets - function names that are blocked
type ClauseSpec struct {
	ID      string
	Kind    ClauseKind
	Enabled bool
	Amount  int64
	Count   int64
	Window  int64
	Targets []string
}

// ActionContext is everything the engine knows about the crossing that is
// being evaluated.
//
// It is supplied by the caller, never read from ambient state, so evaluation
// stays deterministic.
type ActionContext struct {
	// Action is the name of the function being invoked, e.g. "AgentPayout".
	Action string
	// Recipient is the destination of the crossing.
	Recipient string
	// Amount is the size of the crossing in ugnot.
	Amount int64
	// CallerRealm is the package path of the realm that initiated the
	// crossing. An empty value means the crossing came from a plain
	// account rather than from a realm.
	CallerRealm string
	// Balance is the vault balance observed before the crossing.
	Balance int64
	// BreakerTripped reports whether the circuit breaker is currently open.
	BreakerTripped bool
	// Now is the engine's clock, in unix seconds.
	Now int64
	// WindowLog holds the unix timestamps of the crossings that happened
	// inside the current window, oldest first.
	WindowLog []int64
}

// Verdict is the outcome of evaluating one clause.
type Verdict struct {
	// Clause is the id of the clause that produced the verdict.
	Clause string
	// Kind is the kind of the clause that produced the verdict.
	Kind ClauseKind
	// Allowed reports whether the clause permits the crossing.
	Allowed bool
	// Code is the halt code of a refusal, empty for an allowance.
	Code string
	// Reason explains the verdict in plain language.
	Reason string
}

// HaltMessage builds the canonical halt message for a refusal.
//
// The format is fixed: LINTEL_HALT:<clause>:<code>:<reason>.
func HaltMessage(clause string, code string, reason string) string {
	return HaltPrefix + clause + ":" + code + ":" + reason
}

// ParseAmount parses an amount written either as a bare integer ("100000")
// or with the denomination suffix ("100000ugnot"). It reports whether the
// text was a well-formed, strictly positive amount.
func ParseAmount(text string) (int64, bool) {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return 0, false
	}
	if strings.HasSuffix(trimmed, AmountSuffix) {
		trimmed = strings.TrimSuffix(trimmed, AmountSuffix)
	}
	trimmed = strings.TrimSpace(trimmed)
	if trimmed == "" {
		return 0, false
	}
	value, err := strconv.ParseInt(trimmed, 10, 64)
	if err != nil || value <= 0 {
		return 0, false
	}
	return value, true
}

// FormatAmount renders an amount with its denomination.
func FormatAmount(amount int64) string {
	return strconv.FormatInt(amount, 10) + AmountSuffix
}

// ParseTargets splits clause parameters into a list of targets.
//
// Each parameter may itself hold a comma separated list, so both
// ["a,b"] and ["a", "b"] describe the same target set.
func ParseTargets(params []string) []string {
	targets := []string{}
	for _, param := range params {
		for _, part := range strings.Split(param, ",") {
			part = strings.TrimSpace(part)
			if part != "" {
				targets = append(targets, part)
			}
		}
	}
	return targets
}

// BuildClauseSpec turns raw clause parameters into a typed clause spec.
//
// The parameter meaning depends on the kind:
//
//	ClauseMaxSingleOutflow   one amount, e.g. "1000000ugnot"
//	ClauseRecipientAllowlist  one or more recipients
//	ClauseWindowCap          a count and a window length, e.g. "3", "60"
//	ClauseCircuitBreaker     no parameters
//	ClauseReserveFloor       one amount, e.g. "500000ugnot"
//	ClauseRealmHopAllowlist  one or more realm package paths
//	ClauseFunctionBlocklist  one or more function names
//
// The second return value reports whether the parameters were usable.
func BuildClauseSpec(id string, kind ClauseKind, params []string) (ClauseSpec, bool) {
	spec := ClauseSpec{ID: id, Kind: kind, Enabled: true}
	switch kind {
	case ClauseMaxSingleOutflow, ClauseReserveFloor:
		if len(params) != 1 {
			return ClauseSpec{}, false
		}
		amount, ok := ParseAmount(params[0])
		if !ok {
			return ClauseSpec{}, false
		}
		spec.Amount = amount
	case ClauseRecipientAllowlist, ClauseRealmHopAllowlist, ClauseFunctionBlocklist:
		if len(params) == 0 {
			return ClauseSpec{}, false
		}
		spec.Targets = ParseTargets(params)
		if len(spec.Targets) == 0 {
			return ClauseSpec{}, false
		}
	case ClauseWindowCap:
		if len(params) != 2 {
			return ClauseSpec{}, false
		}
		count, err := strconv.ParseInt(strings.TrimSpace(params[0]), 10, 64)
		if err != nil || count <= 0 {
			return ClauseSpec{}, false
		}
		window, err := strconv.ParseInt(strings.TrimSpace(params[1]), 10, 64)
		if err != nil || window <= 0 {
			return ClauseSpec{}, false
		}
		spec.Count = count
		spec.Window = window
	case ClauseCircuitBreaker:
		if len(params) != 0 {
			return ClauseSpec{}, false
		}
	default:
		return ClauseSpec{}, false
	}
	return spec, true
}

// EvaluateAll evaluates every enabled clause of the statute against the
// action context and returns one verdict per evaluated clause, in the order
// the clauses were given.
//
// Disabled clauses produce no verdict at all: a disabled clause never
// speaks, it does not quietly allow.
func EvaluateAll(specs []ClauseSpec, ctx ActionContext) []Verdict {
	verdicts := []Verdict{}
	for _, spec := range specs {
		if !spec.Enabled {
			continue
		}
		verdicts = append(verdicts, evaluateOne(spec, ctx))
	}
	return verdicts
}

// evaluateOne evaluates a single clause.
func evaluateOne(spec ClauseSpec, ctx ActionContext) Verdict {
	verdict := Verdict{Clause: spec.ID, Kind: spec.Kind, Allowed: true}
	switch spec.Kind {
	case ClauseMaxSingleOutflow:
		if ctx.Amount > spec.Amount {
			return refuse(spec, CodeMaxSingleOutflowExceeded,
				"amount "+FormatAmount(ctx.Amount)+" exceeds the cap of "+FormatAmount(spec.Amount))
		}
		verdict.Reason = "amount is within the cap"
	case ClauseRecipientAllowlist:
		if !contains(spec.Targets, ctx.Recipient) {
			return refuse(spec, CodeUnlistedRecipient,
				"recipient "+ctx.Recipient+" is not on the allowlist")
		}
		verdict.Reason = "recipient is on the allowlist"
	case ClauseRealmHopAllowlist:
		if !contains(spec.Targets, ctx.CallerRealm) {
			return refuse(spec, CodeUnauthorizedRealmHop,
				"realm "+ctx.CallerRealm+" may not cross the gate")
		}
		verdict.Reason = "realm may cross the gate"
	case ClauseWindowCap:
		inWindow := countInWindow(ctx.WindowLog, ctx.Now, spec.Window)
		if inWindow >= spec.Count {
			return refuse(spec, CodeWindowCapExceeded,
				"window already holds "+strconv.FormatInt(inWindow, 10)+
					" crossings, the cap is "+strconv.FormatInt(spec.Count, 10))
		}
		verdict.Reason = "window has room for one more crossing"
	case ClauseReserveFloor:
		if ctx.Balance-ctx.Amount < spec.Amount {
			return refuse(spec, CodeReserveFloorBreach,
				"balance would fall to "+FormatAmount(ctx.Balance-ctx.Amount)+
					", below the floor of "+FormatAmount(spec.Amount))
		}
		verdict.Reason = "balance stays above the reserve floor"
	case ClauseFunctionBlocklist:
		if contains(spec.Targets, ctx.Action) {
			return refuse(spec, CodeBlockedFunction, "function "+ctx.Action+" is blocked")
		}
		verdict.Reason = "function is not blocked"
	case ClauseCircuitBreaker:
		if ctx.BreakerTripped {
			return refuse(spec, CodeCircuitBreakerTripped, "the circuit breaker is tripped")
		}
		verdict.Reason = "the circuit breaker is closed"
	default:
		return refuse(spec, CodeBlockedFunction, "unknown clause kind")
	}
	return verdict
}

// refuse builds a refusal verdict.
func refuse(spec ClauseSpec, code string, reason string) Verdict {
	return Verdict{
		Clause:  spec.ID,
		Kind:    spec.Kind,
		Allowed: false,
		Code:    code,
		Reason:  reason,
	}
}

// Assert panics with the canonical halt message when any verdict refuses.
//
// The first refusal in the order of the verdicts wins, so the halt always
// names the same clause for the same input.
func Assert(verdicts []Verdict) {
	for _, verdict := range verdicts {
		if !verdict.Allowed {
			panic(HaltMessage(verdict.Clause, verdict.Code, verdict.Reason))
		}
	}
}

// FirstRefusal returns the first refusal among the verdicts.
func FirstRefusal(verdicts []Verdict) (Verdict, bool) {
	for _, verdict := range verdicts {
		if !verdict.Allowed {
			return verdict, true
		}
	}
	return Verdict{}, false
}

// FormatAuditRow renders one verdict as a deterministic audit row.
//
// The row is a single line of pipe separated key/value pairs, always in the
// same field order, so audit logs can be diffed and grepped.
func FormatAuditRow(verdict Verdict) string {
	result := "ALLOWED"
	if !verdict.Allowed {
		result = "HALTED"
	}
	parts := []string{
		"clause=" + verdict.Clause,
		"kind=" + verdict.Kind.String(),
		"result=" + result,
		"code=" + verdict.Code,
		"reason=" + verdict.Reason,
	}
	return strings.Join(parts, "|")
}

// contains reports whether the list holds the value.
func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

// countInWindow counts the crossings that happened inside the window that
// ends at now and is window seconds long.
func countInWindow(log []int64, now int64, window int64) int64 {
	count := int64(0)
	for _, stamp := range log {
		if stamp > now-window {
			count++
		}
	}
	return count
}
