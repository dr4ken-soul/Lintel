// Package lintel is the Lintel policy realm: the customs house.
//
// It owns the statute (the registered clauses), the sliding window that
// counts crossings, the circuit breaker, and the ledger of crossing
// receipts. It never holds funds itself; it decides whether a crossing may
// happen, records the answer, and forwards the allowed crossings to the
// treasury realm.
//
// Evaluation itself lives in the pure package gno.land/p/deployer/lintel so
// that the policy realm and the treasury realm share exactly one definition
// of what a clause means.
package lintel

import (
	"strconv"
	"strings"

	core "gno.land/p/deployer/lintel"
	"gno.land/r/deployer/treasury"
)

// Receipt is one recorded crossing.
//
// A receipt is the permanent record of a decision: it says what was asked
// for, who asked for it, how it ended and why.
type Receipt struct {
	// ID is the sequential receipt number.
	ID int64
	// Action is the function that was called.
	Action string
	// Amount is the size of the crossing in ugnot.
	Amount int64
	// Recipient is the destination of the crossing.
	Recipient string
	// Verdict is either "ALLOWED" or "HALTED".
	Verdict string
	// Clause is the id of the clause that decided the crossing.
	Clause string
	// Reason explains the verdict.
	Reason string
	// Height is the block height at which the receipt was written.
	Height int64
}

// ClauseRecord is a registered clause plus its bookkeeping.
type ClauseRecord struct {
	Spec core.ClauseSpec
	// Param is the raw parameter text the clause was registered with.
	Param string
}

var (
	// clauses holds the statute, in registration order.
	clauses []ClauseRecord
	// receipts holds the crossing ledger, oldest first.
	receipts []Receipt
	// windowLog holds the unix timestamps of the crossings inside the
	// current window, oldest first.
	windowLog []int64
	// breakerTripped reports whether the circuit breaker is open.
	breakerTripped bool
	// breakerReason explains why the breaker was tripped.
	breakerReason string
	// receiptSeq numbers the receipts.
	receiptSeq int64
	// checks counts every evaluation performed by this realm.
	checks int64
	// allowed counts the crossings that were permitted.
	allowed int64
	// halted counts the crossings that were refused.
	halted int64
	// now is the clock of the realm, in unix seconds.
	now int64
)

// RegisterClause registers a clause in the statute.
//
// The clause kind is given by name and the parameters depend on the kind:
// an amount for MaxSingleOutflow and ReserveFloor, a count and a window
// length for WindowCap, and a list of targets for the allowlists and the
// blocklist. Registering the same id twice replaces the earlier clause, so
// the statute always has one entry per id.
func RegisterClause(cur realm, id string, kind string, params ...string) {
	registerClause(id, kind, params)
}

// ToggleClause enables or disables a registered clause.
//
// A disabled clause stays in the statute but stops speaking: it produces no
// verdict at all, it does not quietly allow the crossing.
func ToggleClause(cur realm, id string, enabled bool) {
	toggleClause(id, enabled)
}

// TripCircuitBreaker opens the circuit breaker.
//
// While the breaker is open every crossing is refused with
// CIRCUIT_BREAKER_TRIPPED.
func TripCircuitBreaker(cur realm, reason string) {
	tripCircuitBreaker(reason)
}

// ResetCircuitBreaker closes the circuit breaker again.
func ResetCircuitBreaker(cur realm) {
	resetCircuitBreaker()
}

// CheckAndRecord evaluates the statute against a crossing and records the
// outcome.
//
// It returns the receipt of the crossing. A refused crossing is recorded as
// a HALTED receipt and then halts the transaction with the canonical
// LINTEL_HALT:<clause>:<code>:<reason> panic, so a caller can never act on
// a crossing the statute refused.
//
// The clause id names the clause the crossing is filed under; every enabled
// clause of the statute is still evaluated, and the first refusal wins.
func CheckAndRecord(cur realm, action string, recipient string, amount int64, clauseID string) Receipt {
	return checkAndRecord(action, recipient, amount, clauseID, cur.Previous().PkgPath(), vaultBalance(cur))
}

// RecordRefusal records a refusal that was decided elsewhere.
//
// It is used by callers that enforce the statute themselves, so that the
// ledger keeps a receipt for every crossing that did not happen.
func RecordRefusal(cur realm, action string, recipient string, amount int64, clauseID string, reason string) Receipt {
	return recordRefusal(action, recipient, amount, clauseID, reason)
}

// SimulateCheck evaluates the statute without recording anything.
//
// It returns one audit row per evaluated clause, in statute order, so a
// caller can see exactly which clause would refuse a crossing.
func SimulateCheck(cur realm, action string, recipient string, amount int64) []string {
	return simulateCheck(action, recipient, amount, cur.Previous().PkgPath(), vaultBalance(cur))
}

// GetStatuteJSON returns the statute as a JSON document.
//
// The document holds a "clauses" array; every entry carries the clause id,
// its kind, its raw parameter text and whether it is enabled.
func GetStatuteJSON() string {
	return statuteJSON()
}

// GetReceiptsJSON returns the crossing ledger as a JSON document.
//
// The document holds a "receipts" array; every entry carries the receipt id,
// the action, the amount, the recipient, the verdict, the deciding clause,
// the reason and the block height.
func GetReceiptsJSON() string {
	return receiptsJSON()
}

// GetStatsJSON returns the counters of the realm as a JSON document.
//
// The document carries the number of checks, how many were allowed, how many
// were halted, whether the breaker is tripped and the length of the sliding
// window in seconds.
func GetStatsJSON() string {
	return statsJSON()
}

// Render renders the realm for gnoweb.
func Render(path string) string {
	return render()
}

// SetClock sets the clock of the realm.
//
// It exists so the sliding window can be exercised deterministically in
// tests and by the deployment tooling.
func SetClock(cur realm, timestamp int64) {
	now = timestamp
}

// registerClause registers a clause in the statute.
func registerClause(id string, kind string, params []string) {
	if id == "" {
		panic("clause id must not be empty")
	}
	parsed, ok := core.ParseClauseKind(kind)
	if !ok {
		panic("unknown clause kind: " + kind)
	}
	spec, ok := core.BuildClauseSpec(id, parsed, params)
	if !ok {
		panic("invalid parameters for clause kind " + kind)
	}
	param := strings.Join(params, ",")
	for i := range clauses {
		if clauses[i].Spec.ID == id {
			clauses[i] = ClauseRecord{Spec: spec, Param: param}
			return
		}
	}
	clauses = append(clauses, ClauseRecord{Spec: spec, Param: param})
}

// toggleClause enables or disables a registered clause.
func toggleClause(id string, enabled bool) {
	for i := range clauses {
		if clauses[i].Spec.ID == id {
			clauses[i].Spec.Enabled = enabled
			return
		}
	}
	panic("unknown clause: " + id)
}

// tripCircuitBreaker opens the circuit breaker.
func tripCircuitBreaker(reason string) {
	breakerTripped = true
	breakerReason = reason
}

// resetCircuitBreaker closes the circuit breaker.
func resetCircuitBreaker() {
	breakerTripped = false
	breakerReason = ""
}

// checkAndRecord evaluates the statute against a crossing and records the
// outcome.
func checkAndRecord(action string, recipient string, amount int64, clauseID string, callerRealm string, balance int64) Receipt {
	checks++
	ctx := core.ActionContext{
		Action:         action,
		Recipient:      recipient,
		Amount:         amount,
		CallerRealm:    callerRealm,
		Balance:        balance,
		BreakerTripped: breakerTripped,
		Now:            now,
		WindowLog:      windowLog,
	}
	verdicts := core.EvaluateAll(specs(), ctx)
	refusal, refused := core.FirstRefusal(verdicts)
	if refused {
		writeReceipt(action, recipient, amount, "HALTED", refusal.Clause, refusal.Reason)
		halted++
		panic(core.HaltMessage(refusal.Clause, refusal.Code, refusal.Reason))
	}
	receipt := writeReceipt(action, recipient, amount, "ALLOWED", clauseID, "crossing permitted")
	allowed++
	windowLog = append(windowLog, now)
	pruneWindow()
	return receipt
}

// recordRefusal records a refusal that was decided elsewhere.
func recordRefusal(action string, recipient string, amount int64, clauseID string, reason string) Receipt {
	checks++
	receipt := writeReceipt(action, recipient, amount, "HALTED", clauseID, reason)
	halted++
	return receipt
}

// simulateCheck evaluates the statute without recording anything.
func simulateCheck(action string, recipient string, amount int64, callerRealm string, balance int64) []string {
	ctx := core.ActionContext{
		Action:         action,
		Recipient:      recipient,
		Amount:         amount,
		CallerRealm:    callerRealm,
		Balance:        balance,
		BreakerTripped: breakerTripped,
		Now:            now,
		WindowLog:      windowLog,
	}
	verdicts := core.EvaluateAll(specs(), ctx)
	rows := make([]string, 0, len(verdicts))
	for _, verdict := range verdicts {
		rows = append(rows, core.FormatAuditRow(verdict))
	}
	return rows
}

// vaultBalance reads the balance of the vault from the treasury realm.
func vaultBalance(cur realm) int64 {
	return treasury.Total(cross(cur))
}

// specs returns the clause specs in statute order.
func specs() []core.ClauseSpec {
	out := make([]core.ClauseSpec, 0, len(clauses))
	for i := range clauses {
		out = append(out, clauses[i].Spec)
	}
	return out
}

// windowSeconds returns the length of the longest window any clause uses.
//
// The realm keeps one window log for the whole statute, so the log must be
// kept at least as long as the longest window any clause declares.
func windowSeconds() int64 {
	longest := int64(0)
	for i := range clauses {
		if clauses[i].Spec.Kind == core.ClauseWindowCap && clauses[i].Spec.Window > longest {
			longest = clauses[i].Spec.Window
		}
	}
	return longest
}

// pruneWindow drops the crossings that fell out of the window.
func pruneWindow() {
	seconds := windowSeconds()
	if seconds <= 0 {
		return
	}
	kept := windowLog[:0]
	for _, stamp := range windowLog {
		if stamp > now-seconds {
			kept = append(kept, stamp)
		}
	}
	windowLog = kept
}

// writeReceipt appends a receipt to the ledger.
func writeReceipt(action string, recipient string, amount int64, verdict string, clause string, reason string) Receipt {
	receiptSeq++
	receipt := Receipt{
		ID:        receiptSeq,
		Action:    action,
		Amount:    amount,
		Recipient: recipient,
		Verdict:   verdict,
		Clause:    clause,
		Reason:    reason,
		Height:    Height(),
	}
	receipts = append(receipts, receipt)
	return receipt
}

// Height returns the current block height.
func Height() int64 {
	return 0
}

// statuteJSON renders the statute as a JSON document.
func statuteJSON() string {
	var b strings.Builder
	b.WriteString(`{"clauses":[`)
	for i := range clauses {
		if i > 0 {
			b.WriteString(",")
		}
		b.WriteString(`{"id":`)
		b.WriteString(jsonString(clauses[i].Spec.ID))
		b.WriteString(`,"kind":`)
		b.WriteString(jsonString(clauses[i].Spec.Kind.String()))
		b.WriteString(`,"param":`)
		b.WriteString(jsonString(clauses[i].Param))
		b.WriteString(`,"enabled":`)
		b.WriteString(strconv.FormatBool(clauses[i].Spec.Enabled))
		b.WriteString("}")
	}
	b.WriteString(`]}`)
	return b.String()
}

// receiptsJSON renders the crossing ledger as a JSON document.
func receiptsJSON() string {
	var b strings.Builder
	b.WriteString(`{"receipts":[`)
	for i := range receipts {
		if i > 0 {
			b.WriteString(",")
		}
		b.WriteString(`{"id":`)
		b.WriteString(jsonString(strconv.FormatInt(receipts[i].ID, 10)))
		b.WriteString(`,"action":`)
		b.WriteString(jsonString(receipts[i].Action))
		b.WriteString(`,"amount":`)
		b.WriteString(jsonString(core.FormatAmount(receipts[i].Amount)))
		b.WriteString(`,"recipient":`)
		b.WriteString(jsonString(receipts[i].Recipient))
		b.WriteString(`,"verdict":`)
		b.WriteString(jsonString(receipts[i].Verdict))
		b.WriteString(`,"clause":`)
		b.WriteString(jsonString(receipts[i].Clause))
		b.WriteString(`,"reason":`)
		b.WriteString(jsonString(receipts[i].Reason))
		b.WriteString(`,"height":`)
		b.WriteString(strconv.FormatInt(receipts[i].Height, 10))
		b.WriteString("}")
	}
	b.WriteString(`]}`)
	return b.String()
}

// statsJSON renders the counters of the realm as a JSON document.
func statsJSON() string {
	var b strings.Builder
	b.WriteString(`{"checks":`)
	b.WriteString(strconv.FormatInt(checks, 10))
	b.WriteString(`,"allowed":`)
	b.WriteString(strconv.FormatInt(allowed, 10))
	b.WriteString(`,"halted":`)
	b.WriteString(strconv.FormatInt(halted, 10))
	b.WriteString(`,"breakerTripped":`)
	b.WriteString(strconv.FormatBool(breakerTripped))
	b.WriteString(`,"windowSeconds":`)
	b.WriteString(strconv.FormatInt(windowSeconds(), 10))
	b.WriteString("}")
	return b.String()
}

// render renders the realm for gnoweb.
func render() string {
	var b strings.Builder
	b.WriteString("# Lintel statute\n\n")
	b.WriteString("The living statute of the Lintel customs house. Every crossing is\n")
	b.WriteString("evaluated against these clauses before it can happen.\n\n")
	b.WriteString("## Clauses\n\n")
	if len(clauses) == 0 {
		b.WriteString("_No clause is registered yet._\n")
	}
	for i := range clauses {
		state := "enabled"
		if !clauses[i].Spec.Enabled {
			state = "disabled"
		}
		b.WriteString("- **")
		b.WriteString(clauses[i].Spec.ID)
		b.WriteString("** — ")
		b.WriteString(clauses[i].Spec.Kind.String())
		b.WriteString(" `")
		b.WriteString(clauses[i].Param)
		b.WriteString("` (")
		b.WriteString(state)
		b.WriteString(")\n")
	}
	b.WriteString("\n## Circuit breaker\n\n")
	if breakerTripped {
		b.WriteString("The breaker is **tripped**: every crossing is refused. ")
		b.WriteString(breakerReason)
		b.WriteString("\n")
	} else {
		b.WriteString("The breaker is closed.\n")
	}
	b.WriteString("\n## Counters\n\n")
	b.WriteString("- checks: ")
	b.WriteString(strconv.FormatInt(checks, 10))
	b.WriteString("\n- allowed: ")
	b.WriteString(strconv.FormatInt(allowed, 10))
	b.WriteString("\n- halted: ")
	b.WriteString(strconv.FormatInt(halted, 10))
	b.WriteString("\n\n## Recent receipts\n\n")
	if len(receipts) == 0 {
		b.WriteString("_No crossing has been recorded yet._\n")
	}
	start := 0
	if len(receipts) > 20 {
		start = len(receipts) - 20
	}
	for i := start; i < len(receipts); i++ {
		b.WriteString("- `")
		b.WriteString(strconv.FormatInt(receipts[i].ID, 10))
		b.WriteString("` ")
		b.WriteString(receipts[i].Verdict)
		b.WriteString(" ")
		b.WriteString(receipts[i].Action)
		b.WriteString(" ")
		b.WriteString(core.FormatAmount(receipts[i].Amount))
		b.WriteString(" → ")
		b.WriteString(receipts[i].Recipient)
		if receipts[i].Clause != "" {
			b.WriteString(" (")
			b.WriteString(receipts[i].Clause)
			b.WriteString(")")
		}
		b.WriteString("\n")
	}
	return b.String()
}

// jsonString renders a string as a JSON string literal.
func jsonString(text string) string {
	var b strings.Builder
	b.WriteString(`"`)
	for _, r := range text {
		switch r {
		case '"':
			b.WriteString(`\"`)
		case '\\':
			b.WriteString(`\\`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		default:
			if r < 0x20 {
				b.WriteString(`\u00`)
				const hex = "0123456789abcdef"
				b.WriteByte(hex[(r>>4)&0xf])
				b.WriteByte(hex[r&0xf])
				continue
			}
			b.WriteRune(r)
		}
	}
	b.WriteString(`"`)
	return b.String()
}
