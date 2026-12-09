// Package lintel is the deterministic policy core of the Lintel statute
// engine.
//
// It is a pure package: it holds no state, imports no realm package, reads
// no clock and performs no I/O. A verdict is a pure function of the clause
// list, the window spend and the action context supplied by the caller.
package lintel

import (
	"strconv"
	"strings"
)

// ClauseKind identifies the rule enforced by a clause.
//
// Numeric values are stable. The zero value is invalid so an uninitialised
// clause can never accidentally act as a permissive clause.
type ClauseKind int

const (
	// ClauseKindAmountLimit limits the amount of a single action.
	ClauseKindAmountLimit ClauseKind = iota + 1
	// ClauseKindRecipientAllowlist restricts payment recipients.
	ClauseKindRecipientAllowlist
	// ClauseKindOriginLock requires the caller and origin caller to match.
	ClauseKindOriginLock
	// ClauseKindFunctionLock blocks named functions.
	ClauseKindFunctionLock
	// ClauseKindWindowCap limits spend within a sliding block window.
	ClauseKindWindowCap
	// ClauseKindReserveFloor keeps a basis-point reserve in the vault.
	ClauseKindReserveFloor
	// ClauseKindDirectUser restricts a clause to direct user calls.
	ClauseKindDirectUser
)

// Stable refusal codes. These values are part of the package contract.
const (
	// CodeMaxSingleOutflowExceeded is raised when an action exceeds its cap.
	CodeMaxSingleOutflowExceeded = "MAX_SINGLE_OUTFLOW_EXCEEDED"
	// CodeUnlistedRecipient is raised for an unlisted recipient.
	CodeUnlistedRecipient = "UNLISTED_RECIPIENT"
	// CodeUnauthorizedRealmHop is raised when caller and origin differ.
	CodeUnauthorizedRealmHop = "UNAUTHORIZED_REALM_HOP"
	// CodeWindowCapExceeded is raised when a window budget is exhausted.
	CodeWindowCapExceeded = "WINDOW_CAP_EXCEEDED"
	// CodeReserveFloorBreach is raised when the reserve floor would be hit.
	CodeReserveFloorBreach = "RESERVE_FLOOR_BREACH"
	// CodeBlockedFunction is raised for a blocked function.
	CodeBlockedFunction = "BLOCKED_FUNCTION"
	// CodeDirectUserRequired is raised when a direct user call is required.
	CodeDirectUserRequired = "DIRECT_USER_REQUIRED"
)

// HaltPrefix is the fixed prefix of every canonical halt message.
const HaltPrefix = "LINTEL_HALT:"

// ActionContext is the immutable description of the action being evaluated.
//
// All fields are supplied by the caller. The pure package never consults
// ambient chain state.
type ActionContext struct {
	// RealmPath is the package path of the realm handling the action.
	RealmPath string
	// FuncName is the name of the invoked function.
	FuncName string
	// Caller is the immediate caller address.
	Caller address
	// OriginCaller is the original caller address.
	OriginCaller address
	// IsDirectUserCall reports whether the action came directly from a user.
	IsDirectUserCall bool
	// CoinsSent is the number of coins attached to the action.
	CoinsSent int64
	// Recipient is the payment destination.
	Recipient address
	// Amount is the amount requested by the action.
	Amount int64
	// Args holds the action arguments.
	Args []string
	// BlockHeight is the height at which the action is evaluated.
	BlockHeight int64
	// VaultBalanceBefore is the vault balance before the action.
	VaultBalanceBefore int64
}

// ClauseSpec is one registered clause of the statute.
//
// Fields have meaning according to Kind. A clause is evaluated only when
// Active is true.
type ClauseSpec struct {
	// ID uniquely identifies the clause.
	ID string
	// Title is the human-readable clause title.
	Title string
	// Kind is the rule enforced by the clause.
	Kind ClauseKind
	// MaxAmount is the maximum amount for ClauseKindAmountLimit.
	MaxAmount int64
	// WindowBlocks is the length of the sliding window in blocks.
	WindowBlocks int64
	// WindowCap is the spend limit for ClauseKindWindowCap.
	WindowCap int64
	// MinReserveBps is the reserve floor in basis points.
	MinReserveBps int64
	// AllowedRecipients is the recipient allowlist.
	AllowedRecipients []address
	// BlockedFuncs lists blocked function names.
	BlockedFuncs []string
	// RequireDirect requires a direct user call.
	RequireDirect bool
	// Active enables the clause when true.
	Active bool
}

// Verdict is the outcome of evaluating all active clauses.
//
// Exactly one verdict is returned. On refusal, ClauseID and Code identify
// the first refusing clause in clause-list order.
type Verdict struct {
	// Allowed reports whether the action may proceed.
	Allowed bool
	// ClauseID identifies the refusing clause, or is empty on allowance.
	ClauseID string
	// Code is the stable refusal code, or is empty on allowance.
	Code string
	// Reason explains the verdict.
	Reason string
	// RemainingBudget is the remaining spend in the most restrictive window.
	RemainingBudget int64
}

// EvaluateAll evaluates the active clauses in list order and returns one
// verdict. The first refusal wins, making the result deterministic and O(N).
//
// RemainingBudget is derived from the most restrictive active window clause.
// On allowance it is that window's remaining budget after this action. On a
// window refusal it is zero; a refusal by another clause preserves the
// remaining budget that was known when that refusal was reached.
func EvaluateAll(clauses []ClauseSpec, windowSpent int64, ctx ActionContext) Verdict {
	remaining := remainingBudget(clauses, windowSpent, ctx.Amount)
	for i := range clauses {
		clause := clauses[i]
		if !clause.Active {
			continue
		}
		if clause.RequireDirect && !ctx.IsDirectUserCall {
			return refusal(clause, CodeDirectUserRequired, "direct user call required", remaining)
		}
		switch clause.Kind {
		case ClauseKindAmountLimit:
			if ctx.Amount > clause.MaxAmount {
				return refusal(clause, CodeMaxSingleOutflowExceeded,
					"amount "+strconv.FormatInt(ctx.Amount, 10)+
						" exceeds maximum "+strconv.FormatInt(clause.MaxAmount, 10), remaining)
			}
		case ClauseKindRecipientAllowlist:
			if !containsAddress(clause.AllowedRecipients, ctx.Recipient) {
				return refusal(clause, CodeUnlistedRecipient,
					"recipient "+ctx.Recipient.String()+" is not allowlisted", remaining)
			}
		case ClauseKindOriginLock:
			if ctx.Caller != ctx.OriginCaller {
				return refusal(clause, CodeUnauthorizedRealmHop,
					"caller does not match origin caller", remaining)
			}
		case ClauseKindFunctionLock:
			if containsString(clause.BlockedFuncs, ctx.FuncName) {
				return refusal(clause, CodeBlockedFunction,
					"function "+ctx.FuncName+" is blocked", remaining)
			}
		case ClauseKindWindowCap:
			if windowSpent+ctx.Amount > clause.WindowCap {
				return refusal(clause, CodeWindowCapExceeded,
					"window budget exceeded", 0)
			}
		case ClauseKindReserveFloor:
			reserve := reserveFloor(ctx.VaultBalanceBefore, clause.MinReserveBps)
			if ctx.VaultBalanceBefore-ctx.Amount < reserve {
				return refusal(clause, CodeReserveFloorBreach,
					"reserve floor of "+strconv.FormatInt(clause.MinReserveBps, 10)+
						" basis points would be breached", remaining)
			}
		case ClauseKindDirectUser:
			if !ctx.IsDirectUserCall {
				return refusal(clause, CodeDirectUserRequired,
					"direct user call required", remaining)
			}
		default:
			return refusal(clause, CodeBlockedFunction,
				"unknown clause kind", remaining)
		}
	}
	return Verdict{Allowed: true, Reason: "all active clauses allow the action", RemainingBudget: remaining}
}

// Assert evaluates the clauses and panics with the canonical halt message
// when the action is refused.
func Assert(clauses []ClauseSpec, windowSpent int64, ctx ActionContext) {
	verdict := EvaluateAll(clauses, windowSpent, ctx)
	if !verdict.Allowed {
		panic(HaltPrefix + verdict.ClauseID + ":" + verdict.Code + ":" + verdict.Reason)
	}
}

// FormatAuditRow renders a verdict and its action context as one
// deterministic, pipe-separated audit row.
func FormatAuditRow(v Verdict, ctx ActionContext) string {
	result := "ALLOWED"
	if !v.Allowed {
		result = "HALTED"
	}
	parts := []string{
		"clause=" + v.ClauseID,
		"result=" + result,
		"code=" + v.Code,
		"reason=" + v.Reason,
		"realm=" + ctx.RealmPath,
		"func=" + ctx.FuncName,
		"caller=" + ctx.Caller.String(),
		"origin=" + ctx.OriginCaller.String(),
		"direct=" + strconv.FormatBool(ctx.IsDirectUserCall),
		"coins=" + strconv.FormatInt(ctx.CoinsSent, 10),
		"recipient=" + ctx.Recipient.String(),
		"amount=" + strconv.FormatInt(ctx.Amount, 10),
		"height=" + strconv.FormatInt(ctx.BlockHeight, 10),
		"remaining=" + strconv.FormatInt(v.RemainingBudget, 10),
	}
	return strings.Join(parts, "|")
}

// remainingBudget returns the smallest remaining budget across active window
// clauses after accounting for the current action.
func remainingBudget(clauses []ClauseSpec, windowSpent int64, amount int64) int64 {
	remaining := int64(-1)
	for i := range clauses {
		clause := clauses[i]
		if !clause.Active || clause.Kind != ClauseKindWindowCap {
			continue
		}
		value := clause.WindowCap - windowSpent - amount
		if value < 0 {
			value = 0
		}
		if remaining < 0 || value < remaining {
			remaining = value
		}
	}
	if remaining < 0 {
		return 0
	}
	return remaining
}

// reserveFloor calculates a basis-point reserve without overflowing.
func reserveFloor(balance int64, bps int64) int64 {
	if balance <= 0 || bps <= 0 {
		return 0
	}
	if bps >= 10000 {
		return balance
	}
	return balance / 10000 * bps + balance%10000*bps/10000
}

func refusal(clause ClauseSpec, code string, reason string, remaining int64) Verdict {
	return Verdict{
		Allowed:         false,
		ClauseID:        clause.ID,
		Code:            code,
		Reason:          reason,
		RemainingBudget: remaining,
	}
}

func containsAddress(list []address, value address) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

func containsString(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}
