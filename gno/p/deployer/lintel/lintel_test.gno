package lintel

import "testing"

const (
	testAddrA address = "g1testrecipient"
	testAddrB address = "g1otherrecipient"
)

func TestPublicContractEvaluateAll(t *testing.T) {
	clauses := []ClauseSpec{{
		ID:                "amount",
		Title:             "Per-call amount",
		Kind:              ClauseKindAmountLimit,
		MaxAmount:         100,
		WindowBlocks:      10,
		WindowCap:         500,
		MinReserveBps:     1000,
		AllowedRecipients: []address{testAddrA},
		BlockedFuncs:      []string{"Rebalance"},
		RequireDirect:     true,
		Active:            true,
	}}
	ctx := ActionContext{
		RealmPath:          "gno.land/r/demo/vault",
		FuncName:           "Payout",
		Caller:             testAddrA,
		OriginCaller:       testAddrA,
		IsDirectUserCall:   true,
		CoinsSent:          10,
		Recipient:          testAddrA,
		Amount:             50,
		Args:               []string{"arg"},
		BlockHeight:        42,
		VaultBalanceBefore: 1000,
	}
	verdict := EvaluateAll(clauses, 25, ctx)
	if !verdict.Allowed {
		t.Fatalf("expected allowed verdict, got %+v", verdict)
	}
	if verdict.ClauseID != "" || verdict.Code != "" {
		t.Fatalf("allowed verdict must not name a refusing clause: %+v", verdict)
	}
	if verdict.RemainingBudget != 0 {
		t.Fatalf("remaining budget %d != 0", verdict.RemainingBudget)
	}
}

func TestEvaluateAllSkipsInactiveClauses(t *testing.T) {
	verdict := EvaluateAll([]ClauseSpec{{
		ID: "inactive", Kind: ClauseKindAmountLimit, MaxAmount: 1, Active: false,
	}}, 0, ActionContext{Amount: 100})
	if !verdict.Allowed {
		t.Fatalf("inactive clause refused: %+v", verdict)
	}
}

func TestRecipientAllowlist(t *testing.T) {
	clause := ClauseSpec{ID: "allow", Kind: ClauseKindRecipientAllowlist, AllowedRecipients: []address{testAddrA}, Active: true}
	allowed := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{Recipient: testAddrA})
	if !allowed.Allowed {
		t.Fatalf("listed recipient refused: %+v", allowed)
	}
	denied := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{Recipient: testAddrB})
	if denied.Allowed || denied.ClauseID != "allow" || denied.Code != CodeUnlistedRecipient {
		t.Fatalf("unlisted recipient not refused with stable code: %+v", denied)
	}
}

func TestOriginLock(t *testing.T) {
	clause := ClauseSpec{ID: "origin", Kind: ClauseKindOriginLock, Active: true}
	allowed := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{Caller: testAddrA, OriginCaller: testAddrA})
	if !allowed.Allowed {
		t.Fatalf("matching origin refused: %+v", allowed)
	}
	denied := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{Caller: testAddrA, OriginCaller: testAddrB})
	if denied.Allowed || denied.ClauseID != "origin" || denied.Code != CodeUnauthorizedRealmHop {
		t.Fatalf("intermediary origin not refused with stable code: %+v", denied)
	}
}

func TestFunctionLock(t *testing.T) {
	clause := ClauseSpec{ID: "func", Kind: ClauseKindFunctionLock, BlockedFuncs: []string{"Rebalance", "Swap"}, Active: true}
	allowed := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{FuncName: "Payout"})
	if !allowed.Allowed {
		t.Fatalf("unblocked function refused: %+v", allowed)
	}
	denied := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{FuncName: "Swap"})
	if denied.Allowed || denied.ClauseID != "func" || denied.Code != CodeBlockedFunction {
		t.Fatalf("blocked function not refused with stable code: %+v", denied)
	}
}

func TestWindowCap(t *testing.T) {
	clause := ClauseSpec{ID: "window", Kind: ClauseKindWindowCap, WindowCap: 100, Active: true}
	allowed := EvaluateAll([]ClauseSpec{clause}, 20, ActionContext{Amount: 30})
	if !allowed.Allowed {
		t.Fatalf("window with room refused: %+v", allowed)
	}
	if allowed.RemainingBudget != 50 {
		t.Fatalf("remaining budget %d != 50", allowed.RemainingBudget)
	}
	denied := EvaluateAll([]ClauseSpec{clause}, 80, ActionContext{Amount: 30})
	if denied.Allowed || denied.ClauseID != "window" || denied.Code != CodeWindowCapExceeded {
		t.Fatalf("window cap not enforced: %+v", denied)
	}
	if denied.RemainingBudget != 0 {
		t.Fatalf("denied remaining budget %d != 0", denied.RemainingBudget)
	}
}

func TestReserveFloor(t *testing.T) {
	clause := ClauseSpec{ID: "reserve", Kind: ClauseKindReserveFloor, MinReserveBps: 2000, Active: true}
	allowed := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{Amount: 800, VaultBalanceBefore: 1000})
	if !allowed.Allowed {
		t.Fatalf("reserve floor with room refused: %+v", allowed)
	}
	denied := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{Amount: 801, VaultBalanceBefore: 1000})
	if denied.Allowed || denied.ClauseID != "reserve" || denied.Code != CodeReserveFloorBreach {
		t.Fatalf("reserve floor not enforced: %+v", denied)
	}
}

func TestDirectUserRequirement(t *testing.T) {
	clause := ClauseSpec{ID: "direct", Kind: ClauseKindDirectUser, RequireDirect: true, Active: true}
	allowed := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{IsDirectUserCall: true})
	if !allowed.Allowed {
		t.Fatalf("direct user call refused: %+v", allowed)
	}
	denied := EvaluateAll([]ClauseSpec{clause}, 0, ActionContext{IsDirectUserCall: false})
	if denied.Allowed || denied.ClauseID != "direct" || denied.Code != CodeDirectUserRequired {
		t.Fatalf("non-direct call not refused with stable code: %+v", denied)
	}
}

func TestRemainingBudgetUsesMostRestrictiveWindow(t *testing.T) {
	clauses := []ClauseSpec{
		{ID: "wide", Kind: ClauseKindWindowCap, WindowCap: 100, Active: true},
		{ID: "narrow", Kind: ClauseKindWindowCap, WindowCap: 40, Active: true},
	}
	verdict := EvaluateAll(clauses, 10, ActionContext{Amount: 5})
	if !verdict.Allowed || verdict.RemainingBudget != 25 {
		t.Fatalf("unexpected remaining budget: %+v", verdict)
	}
}

func TestDeterministicFirstRefusalWins(t *testing.T) {
	clauses := []ClauseSpec{
		{ID: "first", Kind: ClauseKindFunctionLock, BlockedFuncs: []string{"Payout"}, Active: true},
		{ID: "second", Kind: ClauseKindAmountLimit, MaxAmount: 1, Active: true},
	}
	ctx := ActionContext{FuncName: "Payout", Amount: 100}
	first := EvaluateAll(clauses, 0, ctx)
	second := EvaluateAll(clauses, 0, ctx)
	if first.ClauseID != "first" || second.ClauseID != "first" {
		t.Fatalf("first refusal is not deterministic: %+v / %+v", first, second)
	}
	if first.Code != CodeBlockedFunction || second.Code != CodeBlockedFunction {
		t.Fatalf("unstable refusal code: %+v / %+v", first, second)
	}
}

func TestAssertPanicsWithCanonicalMessage(t *testing.T) {
	clauses := []ClauseSpec{{ID: "amount", Kind: ClauseKindAmountLimit, MaxAmount: 10, Active: true}}
	message, ok := capturePanic(func() { Assert(clauses, 0, ActionContext{Amount: 11}) })
	if !ok {
		t.Fatal("expected Assert to panic")
	}
	if message != HaltPrefix+"amount:"+CodeMaxSingleOutflowExceeded+":amount 11 exceeds maximum 10" {
		t.Fatalf("unexpected halt message %q", message)
	}
}

func TestAssertPassesOnAllowed(t *testing.T) {
	clauses := []ClauseSpec{{ID: "amount", Kind: ClauseKindAmountLimit, MaxAmount: 10, Active: true}}
	if _, ok := capturePanic(func() { Assert(clauses, 0, ActionContext{Amount: 10}) }); ok {
		t.Fatal("Assert panicked for allowed action")
	}
}

func TestFormatAuditRowIsDeterministic(t *testing.T) {
	v := Verdict{Allowed: false, ClauseID: "amount", Code: CodeMaxSingleOutflowExceeded, Reason: "too large", RemainingBudget: 7}
	ctx := ActionContext{RealmPath: "gno.land/r/demo/vault", FuncName: "Payout", Caller: testAddrA, OriginCaller: testAddrA, Recipient: testAddrB, Amount: 11, BlockHeight: 9}
	first := FormatAuditRow(v, ctx)
	second := FormatAuditRow(v, ctx)
	if first != second {
		t.Fatalf("audit row is not deterministic: %q != %q", first, second)
	}
	for _, field := range []string{"clause=amount", "result=HALTED", "code=MAX_SINGLE_OUTFLOW_EXCEEDED", "realm=gno.land/r/demo/vault", "func=Payout", "remaining=7"} {
		if !containsSubstring(first, field) {
			t.Fatalf("audit row %q missing %q", first, field)
		}
	}
}

func capturePanic(fn func()) (msg string, ok bool) {
	defer func() {
		if recovered := recover(); recovered != nil {
			msg, ok = recovered.(string), true
		}
	}()
	fn()
	return "", false
}

func containsSubstring(text string, part string) bool {
	for i := 0; i+len(part) <= len(text); i++ {
		if text[i:i+len(part)] == part {
			return true
		}
	}
	return false
}
