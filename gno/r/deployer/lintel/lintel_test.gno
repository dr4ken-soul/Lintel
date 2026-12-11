package lintel

import (
	"strings"
	"testing"

	core "gno.land/p/deployer/lintel"
)

const (
	testRealm = "gno.land/r/deployer/lintel"
	testAgent = address("g1testagent")
	testOther = address("g1otheragent")
)

// resetRealm clears the state of the realm so every test starts from the
// same place.
func resetRealm() {
	statutes = nil
	breakers = nil
	receipts = nil
	receiptSeq = 0
	checks = 0
	allowed = 0
	halted = 0
	heightOverride = 100
	heightOverrideSet = true
}

// register is the internal form of RegisterClause used by the tests.
func register(cur realm, targetRealm string, agent address, id string, kind string) string {
	return RegisterClause(
		cur,
		targetRealm,
		agent,
		id,
		"Clause "+id,
		kind,
		1000000,
		0,
		0,
		0,
		"",
		"",
		false,
		"source of "+id,
	)
}

func TestRegisterClauseCreatesStatuteAndReturnsKey(cur realm, t *testing.T) {
	resetRealm()
	key := register(cur, testRealm, testAgent, "cap", "AmountLimit")
	if key != testRealm+"/"+testAgent.String() {
		t.Fatalf("statute key %q is not realm/agent", key)
	}
	st := statutes[key]
	if len(st.Clauses) != 1 {
		t.Fatalf("statute holds %d clauses, want 1", len(st.Clauses))
	}
	if st.Clauses[0].Spec.ID != "cap" {
		t.Fatalf("clause id %q", st.Clauses[0].Spec.ID)
	}
	if !st.Clauses[0].Spec.Active {
		t.Fatal("a fresh clause must be active")
	}
	if st.SourceHash == "" {
		t.Fatal("the statute carries no source hash")
	}
	if st.SourceHash != hashSource("source of cap") {
		t.Fatalf("source hash %q is not the SHA-256 of the registered source", st.SourceHash)
	}
}

func TestRegisterClauseReplacesTheSameID(cur realm, t *testing.T) {
	resetRealm()
	register(cur, testRealm, testAgent, "cap", "AmountLimit")
	RegisterClause(
		cur, testRealm, testAgent, "cap", "New title", "RecipientAllowlist",
		0, 0, 0, 0, "g1payee", "", false, "new source",
	)
	st := statutes[testRealm+"/"+testAgent.String()]
	if len(st.Clauses) != 1 {
		t.Fatalf("statute holds %d clauses, want 1", len(st.Clauses))
	}
	if st.Clauses[0].Spec.Kind != core.ClauseKindRecipientAllowlist {
		t.Fatalf("clause kind was not replaced: %v", st.Clauses[0].Spec.Kind)
	}
	if st.SourceHash != hashSource("new source") {
		t.Fatal("the source hash was not updated")
	}
}

func TestRegisterClauseKeepsStatutesOfAgentsApart(cur realm, t *testing.T) {
	resetRealm()
	register(cur, testRealm, testAgent, "cap", "AmountLimit")
	register(cur, testRealm, testOther, "cap", "AmountLimit")
	if len(statutes) != 2 {
		t.Fatalf("the realm holds %d statutes, want 2", len(statutes))
	}
}

func TestRegisterClauseRejectsBadInput(cur realm, t *testing.T) {
	resetRealm()
	if _, ok := capturePanic(func() { register(cur, "", testAgent, "cap", "AmountLimit") }); !ok {
		t.Fatal("expected a panic for an empty target realm")
	}
	if _, ok := capturePanic(func() { register(cur, testRealm, testAgent, "", "AmountLimit") }); !ok {
		t.Fatal("expected a panic for an empty clause id")
	}
	if _, ok := capturePanic(func() { register(cur, testRealm, testAgent, "cap", "NoSuchKind") }); !ok {
		t.Fatal("expected a panic for an unknown clause kind")
	}
}

func TestRegisterClauseParsesTheParameters(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "allow", "Allowlist", "RecipientAllowlist",
		0, 0, 0, 0, "g1payee, g1other", "", false, "src",
	)
	RegisterClause(
		cur, testRealm, testAgent, "block", "Blocked", "FunctionLock",
		0, 0, 0, 0, "", "AgentPayout, AgentRebalance", false, "src",
	)
	RegisterClause(
		cur, testRealm, testAgent, "window", "Window", "WindowCap",
		0, 50, 1000, 0, "", "", false, "src",
	)
	RegisterClause(
		cur, testRealm, testAgent, "reserve", "Reserve", "ReserveFloor",
		0, 0, 0, 2000, "", "", false, "src",
	)
	st := statutes[testRealm+"/"+testAgent.String()]
	if len(st.Clauses[0].Spec.AllowedRecipients) != 2 {
		t.Fatalf("recipients %v", st.Clauses[0].Spec.AllowedRecipients)
	}
	if len(st.Clauses[1].Spec.BlockedFuncs) != 2 {
		t.Fatalf("blocked funcs %v", st.Clauses[1].Spec.BlockedFuncs)
	}
	if st.Clauses[2].Spec.WindowBlocks != 50 || st.Clauses[2].Spec.WindowCap != 1000 {
		t.Fatalf("window clause %+v", st.Clauses[2].Spec)
	}
	if st.Clauses[3].Spec.MinReserveBps != 2000 {
		t.Fatalf("reserve clause %+v", st.Clauses[3].Spec)
	}
}

func TestToggleClause(cur realm, t *testing.T) {
	resetRealm()
	key := register(cur, testRealm, testAgent, "cap", "AmountLimit")
	ToggleClause(cur, key, "cap", false)
	if statutes[key].Clauses[0].Spec.Active {
		t.Fatal("the clause was not disabled")
	}
	ToggleClause(cur, key, "cap", true)
	if !statutes[key].Clauses[0].Spec.Active {
		t.Fatal("the clause was not enabled again")
	}
	if _, ok := capturePanic(func() { ToggleClause(cur, "nope", "cap", true) }); !ok {
		t.Fatal("expected a panic for an unknown statute")
	}
	if _, ok := capturePanic(func() { ToggleClause(cur, key, "nope", true) }); !ok {
		t.Fatal("expected a panic for an unknown clause")
	}
}

func TestCheckAndRecordAllowsAndRecords(cur realm, t *testing.T) {
	resetRealm()
	register(cur, testRealm, testAgent, "cap", "AmountLimit")
	ok, message := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 400, 1000, "args")
	if !ok {
		t.Fatalf("the crossing was refused: %s", message)
	}
	if allowed != 1 || checks != 1 {
		t.Fatalf("counters: allowed=%d checks=%d", allowed, checks)
	}
	if len(receipts) != 1 || receipts[0].Verdict != "ALLOWED" {
		t.Fatalf("receipts %+v", receipts)
	}
	if !strings.Contains(message, "result=ALLOWED") {
		t.Fatalf("the message is not an audit row: %q", message)
	}
}

func TestCheckAndRecordRefusesWithCanonicalMessage(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "cap", "Cap", "AmountLimit",
		500, 0, 0, 0, "", "", false, "src",
	)
	ok, message := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 600, 1000, "")
	if ok {
		t.Fatal("the crossing was allowed")
	}
	want := core.HaltPrefix + "cap:" + core.CodeMaxSingleOutflowExceeded + ":"
	if !strings.HasPrefix(message, want) {
		t.Fatalf("halt message %q does not start with %q", message, want)
	}
	if halted != 1 {
		t.Fatalf("halted=%d", halted)
	}
	if len(receipts) != 1 || receipts[0].Verdict != "HALTED" {
		t.Fatalf("the refusal was not recorded: %+v", receipts)
	}
	if receipts[0].Clause != "cap" || receipts[0].Code != core.CodeMaxSingleOutflowExceeded {
		t.Fatalf("the receipt does not name the refusing clause: %+v", receipts[0])
	}
}

func TestCheckAndRecordRefusesUnlistedRecipient(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "allow", "Allowlist", "RecipientAllowlist",
		0, 0, 0, 0, "g1payee", "", false, "src",
	)
	ok, message := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1intruder"), 10, 1000, "")
	if ok {
		t.Fatal("the crossing was allowed")
	}
	if !strings.Contains(message, core.CodeUnlistedRecipient) {
		t.Fatalf("halt message %q", message)
	}
}

func TestCheckAndRecordRefusesBlockedFunction(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "block", "Blocked", "FunctionLock",
		0, 0, 0, 0, "", "AgentRebalance", false, "src",
	)
	ok, message := checkAndRecord(testRealm, testAgent, "AgentRebalance", address(""), 10, 1000, "")
	if ok {
		t.Fatal("the crossing was allowed")
	}
	if !strings.Contains(message, core.CodeBlockedFunction) {
		t.Fatalf("halt message %q", message)
	}
}

func TestCheckAndRecordRefusesReserveFloorBreach(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "reserve", "Reserve", "ReserveFloor",
		0, 0, 0, 2000, "", "", false, "src",
	)
	ok, message := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 801, 1000, "")
	if ok {
		t.Fatal("the crossing was allowed")
	}
	if !strings.Contains(message, core.CodeReserveFloorBreach) {
		t.Fatalf("halt message %q", message)
	}
	ok, _ = checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 800, 1000, "")
	if !ok {
		t.Fatal("a crossing that keeps the reserve was refused")
	}
}

func TestCheckAndRecordEnforcesTheSlidingBlockWindow(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "window", "Window", "WindowCap",
		0, 10, 1000, 0, "", "", false, "src",
	)
	if ok, _ := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 600, 1000, ""); !ok {
		t.Fatal("the first crossing was refused")
	}
	ok, message := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 500, 1000, "")
	if ok {
		t.Fatal("the window cap was not enforced")
	}
	if !strings.Contains(message, core.CodeWindowCapExceeded) {
		t.Fatalf("halt message %q", message)
	}
	// Move past the window: the old crossing falls out of it.
	heightOverride = 111
	if ok, _ := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 900, 1000, ""); !ok {
		t.Fatal("the crossing was refused after the window moved on")
	}
}

func TestSimulateCheckWithSpentUsesExplicitWindowSpend(cur realm, t *testing.T) {
	resetRealm()
	agent := address("g1windowagent")
	key := RegisterClause(
		cur,
		testRealm,
		agent,
		"window-cap",
		"Window cap",
		"WindowCap",
		1000000,
		100,
		1000000,
		0,
		"",
		"",
		false,
		"source",
	)
	if key == "" {
		t.Fatal("the clause was not registered")
	}

	before := GetStatsJSON()
	row := SimulateCheckWithSpent(testRealm, agent, "AgentPayout", address("g1payee"), 400000, 1000000, 800000)
	if !strings.Contains(row, "result=HALTED") {
		t.Fatalf("explicit window spend did not halt: %q", row)
	}
	if !strings.Contains(row, "code="+core.CodeWindowCapExceeded) {
		t.Fatalf("unexpected window refusal: %q", row)
	}
	if GetStatsJSON() != before {
		t.Fatal("the read-only simulation mutated policy state")
	}
}

func TestSimulateCandidateClauseFailsClosedWithoutStatute(cur realm, t *testing.T) {
	resetRealm()
	row := SimulateCandidateClause(testRealm, address("g1missing"), "AgentPayout", address("g1payee"), 400000, 1000000, 800000)
	if !strings.Contains(row, "result=HALTED") {
		t.Fatalf("candidate simulation did not fail closed: %q", row)
	}
	if !strings.Contains(row, "code="+CodeNoStatute) {
		t.Fatalf("candidate simulation did not expose the no-statute code: %q", row)
	}
}

func TestCheckAndRecordRequiresADirectUserCall(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "direct", "Direct", "DirectUser",
		0, 0, 0, 0, "", "", false, "src",
	)
	ok, message := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 10, 1000, "")
	if !ok {
		t.Fatalf("a direct crossing was refused: %s", message)
	}
	if !statutes[testRealm+"/"+testAgent.String()].Clauses[0].Spec.RequireDirect {
		t.Fatal("the direct user clause does not require a direct call")
	}
}

func TestCheckAndRecordResultFailsClosedWhenNoStatuteExists(cur realm, t *testing.T) {
	resetRealm()
	ok, message := CheckAndRecordResult(cur, testAgent, "AgentPayout", address("g1payee"), 10, 1000, "")
	if ok {
		t.Fatal("a crossing without a statute was allowed")
	}
	want := core.HaltPrefix + "no-statute:" + CodeNoStatute + ":"
	if !strings.HasPrefix(message, want) {
		t.Fatalf("halt message %q does not start with %q", message, want)
	}
	if len(receipts) != 0 || checks != 0 || allowed != 0 || halted != 0 {
		t.Fatalf("the failed-closed check mutated policy state: receipts=%d checks=%d allowed=%d halted=%d", len(receipts), checks, allowed, halted)
	}
}

func TestCircuitBreakerRefusesEveryCrossing(cur realm, t *testing.T) {
	resetRealm()
	key := register(cur, testRealm, testAgent, "cap", "AmountLimit")
	TripCircuitBreaker(cur, key, "manual stop")
	ok, message := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 10, 1000, "")
	if ok {
		t.Fatal("the crossing was allowed while the breaker was open")
	}
	want := core.HaltPrefix + "circuit-breaker:" + CodeCircuitBreakerTripped + ":"
	if !strings.HasPrefix(message, want) {
		t.Fatalf("halt message %q does not start with %q", message, want)
	}
	if len(receipts) != 1 || receipts[0].Verdict != "HALTED" {
		t.Fatalf("the refusal was not recorded: %+v", receipts)
	}
	ResetCircuitBreaker(cur, key, "manual start")
	if ok, _ := checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 10, 1000, ""); !ok {
		t.Fatal("the crossing was refused after the breaker was reset")
	}
}

func TestRecordRefusalRejectsDirectUserMutation(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "cap", "Cap", "AmountLimit",
		1000000, 0, 0, 0, "", "", false, "src",
	)
	before := GetStatsJSON()
	testing.SetRealm(testing.NewUserRealm(testAgent))
	result := RecordRefusal(cross(cur), testAgent, "AgentPayout", address("g1payee"), 900, "cap", "forged refusal")
	if !strings.Contains(result, CodeUnauthorizedPolicyMutation) {
		t.Fatalf("the direct-user refusal was not rejected: %q", result)
	}
	after := GetStatsJSON()
	if after != before {
		t.Fatalf("the direct-user refusal mutated policy state: before=%s after=%s", before, after)
	}
}

func TestRecordRefusalDoesNotPanic(cur realm, t *testing.T) {
	resetRealm()
	id := recordRefusal(testRealm, testAgent, "AgentPayout", address("g1bad"), 900, "cap", "manual refusal")
	if id != "1" {
		t.Fatalf("receipt id %q", id)
	}
	if len(receipts) != 1 || receipts[0].Verdict != "HALTED" {
		t.Fatalf("the refusal was not recorded: %+v", receipts)
	}
	if halted != 1 || checks != 1 {
		t.Fatalf("counters: halted=%d checks=%d", halted, checks)
	}
}

func TestSimulateCheckRecordsNothing(cur realm, t *testing.T) {
	resetRealm()
	RegisterClause(
		cur, testRealm, testAgent, "cap", "Cap", "AmountLimit",
		500, 0, 0, 0, "", "", false, "src",
	)
	row := SimulateCheck(cur, testRealm, testAgent, "AgentPayout", address("g1payee"), 600, 1000)
	if !strings.Contains(row, "result=HALTED") {
		t.Fatalf("the audit row does not report the refusal: %q", row)
	}
	if !strings.Contains(row, "code="+core.CodeMaxSingleOutflowExceeded) {
		t.Fatalf("the audit row does not carry the code: %q", row)
	}
	if len(receipts) != 0 || checks != 0 {
		t.Fatalf("the simulation recorded something: receipts=%d checks=%d", len(receipts), checks)
	}
	row = SimulateCheck(cur, testRealm, testAgent, "AgentPayout", address("g1payee"), 100, 1000)
	if !strings.Contains(row, "result=ALLOWED") {
		t.Fatalf("the audit row does not report the allowance: %q", row)
	}
}

func TestGetStatuteJSON(cur realm, t *testing.T) {
	resetRealm()
	register(cur, testRealm, testAgent, "cap", "AmountLimit")
	doc := GetStatuteJSON(testRealm, testAgent.String())
	for _, field := range []string{`"id":"cap"`, `"kind":"AmountLimit"`, `"active":true`, `"sourceHash":"`} {
		if !strings.Contains(doc, field) {
			t.Fatalf("statute JSON %q is missing %q", doc, field)
		}
	}
	missing := GetStatuteJSON(testRealm, "g1nobody")
	if !strings.Contains(missing, `"clauses":[]`) {
		t.Fatalf("an unknown statute does not render an empty clause list: %q", missing)
	}
}

func TestGetReceiptsJSONHonoursTheLimit(cur realm, t *testing.T) {
	resetRealm()
	register(cur, testRealm, testAgent, "cap", "AmountLimit")
	checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 10, 1000, "")
	checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 20, 1000, "")
	doc := GetReceiptsJSON(testRealm, 1)
	if strings.Count(doc, `"verdict"`) != 1 {
		t.Fatalf("the limit was not honoured: %q", doc)
	}
	all := GetReceiptsJSON(testRealm, 0)
	if strings.Count(all, `"verdict"`) != 2 {
		t.Fatalf("the whole ledger is not returned: %q", all)
	}
	other := GetReceiptsJSON("gno.land/r/deployer/other", 0)
	if strings.Count(other, `"verdict"`) != 0 {
		t.Fatalf("receipts of another realm leaked: %q", other)
	}
}

func TestGetStatsJSON(cur realm, t *testing.T) {
	resetRealm()
	register(cur, testRealm, testAgent, "cap", "AmountLimit")
	checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 10, 1000, "")
	doc := GetStatsJSON()
	for _, field := range []string{`"checks":1`, `"allowed":1`, `"halted":0`, `"statutes":1`, `"clauses":1`, `"receipts":1`} {
		if !strings.Contains(doc, field) {
			t.Fatalf("stats JSON %q is missing %q", doc, field)
		}
	}
}

func TestRenderIncludesTheStatuteAndTheReceipts(cur realm, t *testing.T) {
	resetRealm()
	register(cur, testRealm, testAgent, "cap", "AmountLimit")
	checkAndRecord(testRealm, testAgent, "AgentPayout", address("g1payee"), 10, 1000, "")
	out := Render("")
	if !strings.Contains(out, "Lintel statute") || !strings.Contains(out, testAgent.String()) {
		t.Fatalf("the render does not show the statute: %q", out)
	}
	if !strings.Contains(out, "AgentPayout") {
		t.Fatalf("the render does not show the receipt: %q", out)
	}
}

// capturePanic runs fn and returns the panic message, if any.
func capturePanic(fn func()) (msg string, ok bool) {
	defer func() {
		if recovered := recover(); recovered != nil {
			msg, ok = recovered.(string), true
		}
	}()
	fn()
	return "", false
}
