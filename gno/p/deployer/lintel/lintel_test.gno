package lintel

import "testing"

func TestClauseKindRoundTrip(t *testing.T) {
	names := ClauseKindNames()
	if len(names) != 7 {
		t.Fatalf("expected 7 clause kinds, got %d", len(names))
	}
	for _, name := range names {
		kind, ok := ParseClauseKind(name)
		if !ok {
			t.Fatalf("could not parse %q", name)
		}
		if kind.String() != name {
			t.Fatalf("round trip failed: %q -> %q", name, kind.String())
		}
	}
	if _, ok := ParseClauseKind("Nope"); ok {
		t.Fatal("unknown clause kind parsed")
	}
}

func TestClauseKindCodes(t *testing.T) {
	cases := map[ClauseKind]string{
		ClauseMaxSingleOutflow:  CodeMaxSingleOutflowExceeded,
		ClauseRecipientAllowlist: CodeUnlistedRecipient,
		ClauseRealmHopAllowlist:  CodeUnauthorizedRealmHop,
		ClauseWindowCap:          CodeWindowCapExceeded,
		ClauseReserveFloor:       CodeReserveFloorBreach,
		ClauseFunctionBlocklist:  CodeBlockedFunction,
		ClauseCircuitBreaker:     CodeCircuitBreakerTripped,
	}
	for kind, want := range cases {
		if got := kind.Code(); got != want {
			t.Fatalf("kind %v: code %q != %q", kind, got, want)
		}
	}
}

func TestParseAmount(t *testing.T) {
	if amount, ok := ParseAmount("100000ugnot"); !ok || amount != 100000 {
		t.Fatalf("bad parse: %d %v", amount, ok)
	}
	if amount, ok := ParseAmount("42"); !ok || amount != 42 {
		t.Fatalf("bad parse: %d %v", amount, ok)
	}
	if _, ok := ParseAmount("0"); ok {
		t.Fatal("zero amount accepted")
	}
	if _, ok := ParseAmount("-5"); ok {
		t.Fatal("negative amount accepted")
	}
	if _, ok := ParseAmount("abc"); ok {
		t.Fatal("non numeric amount accepted")
	}
	if _, ok := ParseAmount(""); ok {
		t.Fatal("empty amount accepted")
	}
}

func TestFormatAmount(t *testing.T) {
	if got := FormatAmount(100000); got != "100000ugnot" {
		t.Fatalf("bad format: %q", got)
	}
}

func TestParseTargets(t *testing.T) {
	targets := ParseTargets([]string{"a,b", "c"})
	if len(targets) != 3 || targets[0] != "a" || targets[1] != "b" || targets[2] != "c" {
		t.Fatalf("bad targets: %v", targets)
	}
}

func TestBuildClauseSpec(t *testing.T) {
	spec, ok := BuildClauseSpec("cap", ClauseMaxSingleOutflow, []string{"1000000ugnot"})
	if !ok || spec.Amount != 1000000 || !spec.Enabled {
		t.Fatalf("bad spec: %v %v", spec, ok)
	}
	if _, ok := BuildClauseSpec("cap", ClauseMaxSingleOutflow, []string{}); ok {
		t.Fatal("missing amount accepted")
	}
	spec, ok = BuildClauseSpec("window", ClauseWindowCap, []string{"3", "60"})
	if !ok || spec.Count != 3 || spec.Window != 60 {
		t.Fatalf("bad window spec: %v %v", spec, ok)
	}
	if _, ok := BuildClauseSpec("window", ClauseWindowCap, []string{"3"}); ok {
		t.Fatal("partial window spec accepted")
	}
	spec, ok = BuildClauseSpec("list", ClauseRecipientAllowlist, []string{"g1abc,g1def"})
	if !ok || len(spec.Targets) != 2 {
		t.Fatalf("bad list spec: %v %v", spec, ok)
	}
	if _, ok := BuildClauseSpec("x", ClauseKind(99), []string{}); ok {
		t.Fatal("unknown kind accepted")
	}
}

func TestEvaluateAllMaxSingleOutflow(t *testing.T) {
	spec, _ := BuildClauseSpec("cap", ClauseMaxSingleOutflow, []string{"1000ugnot"})
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{Amount: 1000})
	if len(verdicts) != 1 || !verdicts[0].Allowed {
		t.Fatalf("expected allow, got %v", verdicts)
	}
	verdicts = EvaluateAll([]ClauseSpec{spec}, ActionContext{Amount: 1001})
	if len(verdicts) != 1 || verdicts[0].Allowed {
		t.Fatalf("expected halt, got %v", verdicts)
	}
	if verdicts[0].Code != CodeMaxSingleOutflowExceeded {
		t.Fatalf("bad code: %q", verdicts[0].Code)
	}
}

func TestEvaluateAllRecipientAllowlist(t *testing.T) {
	spec, _ := BuildClauseSpec("list", ClauseRecipientAllowlist, []string{"g1ok"})
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{Recipient: "g1ok"})
	if !verdicts[0].Allowed {
		t.Fatalf("expected allow, got %v", verdicts[0])
	}
	verdicts = EvaluateAll([]ClauseSpec{spec}, ActionContext{Recipient: "g1bad"})
	if verdicts[0].Allowed || verdicts[0].Code != CodeUnlistedRecipient {
		t.Fatalf("expected unlisted recipient, got %v", verdicts[0])
	}
}

func TestEvaluateAllRealmHop(t *testing.T) {
	spec, _ := BuildClauseSpec("hops", ClauseRealmHopAllowlist, []string{"gno.land/r/allowed"})
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{CallerRealm: "gno.land/r/allowed"})
	if !verdicts[0].Allowed {
		t.Fatalf("expected allow, got %v", verdicts[0])
	}
	verdicts = EvaluateAll([]ClauseSpec{spec}, ActionContext{CallerRealm: "gno.land/r/other"})
	if verdicts[0].Allowed || verditsCode(verdicts[0]) != CodeUnauthorizedRealmHop {
		t.Fatalf("expected unauthorized hop, got %v", verdicts[0])
	}
}

// verditsCode is a tiny helper kept separate so the assertion above stays
// readable.
func verditsCode(v Verdict) string { return v.Code }

func TestEvaluateAllWindowCap(t *testing.T) {
	spec, _ := BuildClauseSpec("window", ClauseWindowCap, []string{"2", "60"})
	ctx := ActionContext{Now: 1000, WindowLog: []int64{990, 995}}
	verdicts := EvaluateAll([]ClauseSpec{spec}, ctx)
	if verdicts[0].Allowed || verditsCode(verdicts[0]) != CodeWindowCapExceeded {
		t.Fatalf("expected window cap, got %v", verdicts[0])
	}
	ctx = ActionContext{Now: 1000, WindowLog: []int64{990}}
	verdicts = EvaluateAll([]ClauseSpec{spec}, ctx)
	if !verdicts[0].Allowed {
		t.Fatalf("expected allow, got %v", verdicts[0])
	}
}

func TestEvaluateAllReserveFloor(t *testing.T) {
	spec, _ := BuildClauseSpec("floor", ClauseReserveFloor, []string{"500ugnot"})
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{Balance: 1000, Amount: 500})
	if !verdicts[0].Allowed {
		t.Fatalf("expected allow, got %v", verdicts[0])
	}
	verdicts = EvaluateAll([]ClauseSpec{spec}, ActionContext{Balance: 1000, Amount: 501})
	if verdicts[0].Allowed || verditsCode(verdicts[0]) != CodeReserveFloorBreach {
		t.Fatalf("expected reserve floor breach, got %v", verdicts[0])
	}
}

func TestEvaluateAllFunctionBlocklist(t *testing.T) {
	spec, _ := BuildClauseSpec("blocked", ClauseFunctionBlocklist, []string{"AgentPayout"})
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{Action: "AgentPayout"})
	if verdicts[0].Allowed || verditsCode(verdicts[0]) != CodeBlockedFunction {
		t.Fatalf("expected blocked function, got %v", verdicts[0])
	}
	verdicts = EvaluateAll([]ClauseSpec{spec}, ActionContext{Action: "AgentRebalance"})
	if !verdicts[0].Allowed {
		t.Fatalf("expected allow, got %v", verdicts[0])
	}
}

func TestEvaluateAllCircuitBreaker(t *testing.T) {
	spec, _ := BuildClauseSpec("breaker", ClauseCircuitBreaker, nil)
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{BreakerTripped: true})
	if verdicts[0].Allowed || verditsCode(verdicts[0]) != CodeCircuitBreakerTripped {
		t.Fatalf("expected tripped breaker, got %v", verdicts[0])
	}
	verdicts = EvaluateAll([]ClauseSpec{spec}, ActionContext{BreakerTripped: false})
	if !verdicts[0].Allowed {
		t.Fatalf("expected allow, got %v", verdicts[0])
	}
}

func TestEvaluateAllSkipsDisabled(t *testing.T) {
	spec, _ := BuildClauseSpec("cap", ClauseMaxSingleOutflow, []string{"1ugnot"})
	spec.Enabled = false
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{Amount: 1000})
	if len(verdicts) != 0 {
		t.Fatalf("disabled clause produced a verdict: %v", verdicts)
	}
}

func TestEvaluateAllIsDeterministic(t *testing.T) {
	specs := []ClauseSpec{
		{ID: "a", Kind: ClauseMaxSingleOutflow, Enabled: true, Amount: 100},
		{ID: "b", Kind: ClauseRecipientAllowlist, Enabled: true, Targets: []string{"g1ok"}},
		{ID: "c", Kind: ClauseWindowCap, Enabled: true, Count: 1, Window: 60},
	}
	ctx := ActionContext{Amount: 50, Recipient: "g1ok", Now: 10, WindowLog: []int64{9}}
	first := EvaluateAll(specs, ctx)
	second := EvaluateAll(specs, ctx)
	if len(first) != 3 || len(second) != 3 {
		t.Fatalf("expected 3 verdicts, got %d and %d", len(first), len(second))
	}
	for i := range first {
		if FormatAuditRow(first[i]) != FormatAuditRow(second[i]) {
			t.Fatalf("verdict %d is not deterministic", i)
		}
	}
}

func TestAssertPanicsWithCanonicalMessage(t *testing.T) {
	spec, _ := BuildClauseSpec("cap", ClauseMaxSingleOutflow, []string{"10ugnot"})
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{Amount: 100})
	message, ok := capturePanic(func() { Assert(verdicts) })
	if !ok {
		t.Fatal("expected a panic")
	}
	prefix := HaltPrefix + "cap:" + CodeMaxSingleOutflowExceeded + ":"
	if !hasPrefix(message, prefix) {
		t.Fatalf("unexpected message: %q", message)
	}
}

func TestAssertPassesOnAllowed(t *testing.T) {
	spec, _ := BuildClauseSpec("cap", ClauseMaxSingleOutflow, []string{"1000ugnot"})
	verdicts := EvaluateAll([]ClauseSpec{spec}, ActionContext{Amount: 10})
	if _, ok := capturePanic(func() { Assert(verdicts) }); ok {
		t.Fatal("unexpected panic")
	}
}

func TestFirstRefusal(t *testing.T) {
	verdicts := []Verdict{
		{Clause: "a", Allowed: true},
		{Clause: "b", Allowed: false, Code: CodeBlockedFunction},
		{Clause: "c", Allowed: false, Code: CodeUnlistedRecipient},
	}
	refusal, ok := FirstRefusal(verdicts)
	if !ok || refusal.Clause != "b" {
		t.Fatalf("bad first refusal: %v %v", refusal, ok)
	}
}

func TestFormatAuditRow(t *testing.T) {
	row := FormatAuditRow(Verdict{
		Clause:  "cap",
		Kind:    ClauseMaxSingleOutflow,
		Allowed: false,
		Code:    CodeMaxSingleOutflowExceeded,
		Reason:  "too big",
	})
	want := "clause=cap|kind=MaxSingleOutflow|result=HALTED|code=MAX_SINGLE_OUTFLOW_EXCEEDED|reason=too big"
	if row != want {
		t.Fatalf("row %q != %q", row, want)
	}
	row = FormatAuditRow(Verdict{Clause: "cap", Kind: ClauseMaxSingleOutflow, Allowed: true})
	want = "clause=cap|kind=MaxSingleOutflow|result=ALLOWED|code=|reason="
	if row != want {
		t.Fatalf("row %q != %q", row, want)
	}
}

func TestHaltMessage(t *testing.T) {
	msg := HaltMessage("c", CodeUnlistedRecipient, "why")
	if msg != "LINTEL_HALT:c:UNLISTED_RECIPIENT:why" {
		t.Fatalf("bad message %q", msg)
	}
}

// capturePanic runs fn and returns the panic message, if any.
func capturePanic(fn func()) (msg string, ok bool) {
	defer func() {
		if r := recover(); r != nil {
			msg, ok = r.(string), true
		}
	}()
	fn()
	return "", false
}

// hasPrefix reports whether the text starts with the prefix.
func hasPrefix(text string, prefix string) bool {
	return len(text) >= len(prefix) && text[:len(prefix)] == prefix
}
