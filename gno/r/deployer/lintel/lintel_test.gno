package lintel

import (
	"strings"
	"testing"

	core "gno.land/p/deployer/lintel"
)

func resetRealm() {
	clauses = nil
	receipts = nil
	windowLog = nil
	breakerTripped = false
	breakerReason = ""
	receiptSeq = 0
	checks = 0
	allowed = 0
	halted = 0
	now = 1000
}

func TestRegisterAndQueryStatute(t *testing.T) {
	resetRealm()
	registerClause("§01", "MaxSingleOutflow", []string{"500000ugnot"})
	registerClause("§02", "RecipientAllowlist", []string{"g1payee"})
	statute := statuteJSON()
	if !strings.Contains(statute, "§01") || !strings.Contains(statute, "§02") {
		t.Fatalf("statute JSON is missing clauses: %q", statute)
	}
	if !strings.Contains(statute, `"enabled":true`) {
		t.Fatalf("statute JSON is missing enabled state: %q", statute)
	}
}

func TestToggleClause(t *testing.T) {
	resetRealm()
	registerClause("§01", "MaxSingleOutflow", []string{"500000ugnot"})
	toggleClause("§01", false)
	if !strings.Contains(statuteJSON(), `"enabled":false`) {
		t.Fatalf("clause was not disabled: %q", statuteJSON())
	}
}

func TestCheckAndRecordAllowsAndRecords(t *testing.T) {
	resetRealm()
	registerClause("§01", "MaxSingleOutflow", []string{"500000ugnot"})
	receipt := checkAndRecord("AgentPayout", "g1payee", 400000, "§01", "gno.land/r/deployer/treasury", 1000000)
	if receipt.Verdict != "ALLOWED" {
		t.Fatalf("verdict: %q", receipt.Verdict)
	}
	if allowed != 1 || checks != 1 {
		t.Fatalf("counters: allowed=%d checks=%d", allowed, checks)
	}
	if !strings.Contains(receiptsJSON(), `"verdict":"ALLOWED"`) {
		t.Fatalf("receipt JSON is missing allowed receipt: %q", receiptsJSON())
	}
}

func TestCheckAndRecordHaltsWithCanonicalReason(t *testing.T) {
	resetRealm()
	registerClause("§01", "MaxSingleOutflow", []string{"500000ugnot"})
	message, ok := capturePanic(func() {
		checkAndRecord("AgentPayout", "g1payee", 600000, "§01", "gno.land/r/deployer/treasury", 1000000)
	})
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.HasPrefix(message, core.HaltPrefix+"§01:"+core.CodeMaxSingleOutflowExceeded+":") {
		t.Fatalf("unexpected halt message: %q", message)
	}
	if !strings.Contains(receiptsJSON(), `"verdict":"HALTED"`) {
		t.Fatalf("receipt JSON is missing halted receipt: %q", receiptsJSON())
	}
}

func TestCircuitBreakerRefusesCrossing(t *testing.T) {
	resetRealm()
	registerClause("§01", "MaxSingleOutflow", []string{"500000ugnot"})
	registerClause("§00", "CircuitBreaker", nil)
	tripCircuitBreaker("manual stop")
	message, ok := capturePanic(func() {
		checkAndRecord("AgentPayout", "g1payee", 100, "§01", "gno.land/r/deployer/treasury", 1000000)
	})
	if !ok || !strings.Contains(message, core.CodeCircuitBreakerTripped) {
		t.Fatalf("unexpected breaker result: %q ok=%v", message, ok)
	}
	resetCircuitBreaker()
	if breakerTripped {
		t.Fatal("breaker did not reset")
	}
}

func TestRecordRefusalDoesNotPanic(t *testing.T) {
	resetRealm()
	receipt := recordRefusal("AgentPayout", "g1bad", 900000, "§01", "manual refusal")
	if receipt.Verdict != "HALTED" || halted != 1 {
		t.Fatalf("unexpected refusal: %+v halted=%d", receipt, halted)
	}
}

func TestRenderIncludesStatuteAndReceipt(t *testing.T) {
	resetRealm()
	registerClause("§01", "MaxSingleOutflow", []string{"500000ugnot"})
	checkAndRecord("AgentPayout", "g1payee", 100, "§01", "gno.land/r/deployer/treasury", 1000000)
	out := render()
	if !strings.Contains(out, "Lintel statute") || !strings.Contains(out, "§01") {
		t.Fatalf("render is incomplete: %q", out)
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
