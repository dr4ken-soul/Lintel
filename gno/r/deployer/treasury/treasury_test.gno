package treasury

import (
	"strings"
	"testing"

	core "gno.land/p/deployer/lintel"
)

// reset clears the state of the vault so every test starts from the same
// place.
func reset() {
	total = 0
	buckets = map[string]int64{
		AvailableBucket: 0,
		ReserveBucket:   0,
	}
	allowedCallers = []string{PolicyRealmPath}
	blockedFunctions = []string{}
	maxSingleOutflow = 0
	reserveFloor = 0
	rebalanceEnabled = false
	owner = ""
	lastDepositor = ""
	payouts = 0
	deposits = 0
}

func TestDeposit(t *testing.T) {
	reset()
	if got := deposit("g1depositor", 5000); got != 5000 {
		t.Fatalf("total after deposit: %d != 5000", got)
	}
	if got := deposit("g1depositor", 1000); got != 6000 {
		t.Fatalf("total after second deposit: %d != 6000", got)
	}
	if buckets[AvailableBucket] != 6000 {
		t.Fatalf("available bucket: %d != 6000", buckets[AvailableBucket])
	}
	if deposits != 2 {
		t.Fatalf("deposits: %d != 2", deposits)
	}
	if lastDepositor != "g1depositor" {
		t.Fatalf("last depositor: %q", lastDepositor)
	}
}

func TestDepositRejectsNonPositive(t *testing.T) {
	reset()
	if _, ok := capturePanic(func() { deposit("g1x", 0) }); !ok {
		t.Fatal("expected a panic")
	}
	if _, ok := capturePanic(func() { deposit("g1x", -1) }); !ok {
		t.Fatal("expected a panic")
	}
}

func TestAgentPayoutMovesFunds(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	receipt := payout("g1recipient", 1200, PolicyRealmPath)
	if !strings.Contains(receipt, "g1recipient") {
		t.Fatalf("receipt does not name the recipient: %q", receipt)
	}
	if !strings.Contains(receipt, "1200ugnot") {
		t.Fatalf("receipt does not carry the amount: %q", receipt)
	}
	if total != 3800 {
		t.Fatalf("total after payout: %d != 3800", total)
	}
	if buckets[AvailableBucket] != 3800 {
		t.Fatalf("available after payout: %d != 3800", buckets[AvailableBucket])
	}
	if payouts != 1 {
		t.Fatalf("payouts: %d != 1", payouts)
	}
}

func TestAgentPayoutRefusesUnauthorizedCaller(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	message, ok := capturePanic(func() { payout("g1recipient", 100, "gno.land/r/evil") })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeUnauthorizedRealmHop) {
		t.Fatalf("unexpected message: %q", message)
	}
	if !strings.HasPrefix(message, core.HaltPrefix) {
		t.Fatalf("message is not a canonical halt: %q", message)
	}
	if total != 5000 {
		t.Fatalf("funds moved despite the refusal: %d != 5000", total)
	}
}

func TestAgentPayoutRefusesOversizedPayout(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	updateConfig(MaxSingleOutflowKey, "1000ugnot", "g1owner")
	message, ok := capturePanic(func() { payout("g1recipient", 2000, PolicyRealmPath) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeMaxSingleOutflowExceeded) {
		t.Fatalf("unexpected message: %q", message)
	}
}

func TestAgentPayoutRefusesReserveFloorBreach(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	updateConfig(ReserveFloorKey, "4000ugnot", "g1owner")
	message, ok := capturePanic(func() { payout("g1recipient", 2000, PolicyRealmPath) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeReserveFloorBreach) {
		t.Fatalf("unexpected message: %q", message)
	}
	if total != 5000 {
		t.Fatalf("funds moved despite the refusal: %d != 5000", total)
	}
}

func TestAgentPayoutRefusesBlockedFunction(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	updateConfig(BlockedFunctionsKey, "AgentPayout", "g1owner")
	message, ok := capturePanic(func() { payout("g1recipient", 100, PolicyRealmPath) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeBlockedFunction) {
		t.Fatalf("unexpected message: %q", message)
	}
}

func TestAgentPayoutRefusesEmptyRecipient(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	if _, ok := capturePanic(func() { payout("", 100, PolicyRealmPath) }); !ok {
		t.Fatal("expected a panic")
	}
}

func TestAgentRebalance(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	message, ok := capturePanic(func() { rebalance(AvailableBucket, ReserveBucket, 1000, PolicyRealmPath) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeBlockedFunction) {
		t.Fatalf("unexpected message: %q", message)
	}

	updateConfig(RebalanceEnabledKey, "true", "g1owner")
	rebalance(AvailableBucket, ReserveBucket, 1000, PolicyRealmPath)
	if buckets[ReserveBucket] != 1000 {
		t.Fatalf("reserve bucket: %d != 1000", buckets[ReserveBucket])
	}
	if buckets[AvailableBucket] != 4000 {
		t.Fatalf("available bucket: %d != 4000", buckets[AvailableBucket])
	}
	if total != 5000 {
		t.Fatalf("rebalance changed the total: %d != 5000", total)
	}
}

func TestAgentRebalanceRefusesInsufficientBucket(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	updateConfig(RebalanceEnabledKey, "true", "g1owner")
	message, ok := capturePanic(func() { rebalance(ReserveBucket, AvailableBucket, 1000, PolicyRealmPath) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeReserveFloorBreach) {
		t.Fatalf("unexpected message: %q", message)
	}
}

func TestAgentUpdateConfigOwnership(t *testing.T) {
	reset()
	updateConfig(MaxSingleOutflowKey, "1000ugnot", "g1owner")
	if maxSingleOutflow != 1000 {
		t.Fatalf("max single outflow: %d != 1000", maxSingleOutflow)
	}
	if owner != "g1owner" {
		t.Fatalf("owner: %q", owner)
	}
	if _, ok := capturePanic(func() { updateConfig(MaxSingleOutflowKey, "2000ugnot", "g1other") }); !ok {
		t.Fatal("expected a panic for a foreign owner")
	}
	if _, ok := capturePanic(func() { updateConfig("unknown_key", "x", "g1owner") }); !ok {
		t.Fatal("expected a panic for an unknown key")
	}
}

func TestAgentUpdateConfigAppendsUniqueCallers(t *testing.T) {
	reset()
	updateConfig(AllowedCallersKey, "gno.land/r/other", "g1owner")
	updateConfig(AllowedCallersKey, "gno.land/r/other", "g1owner")
	count := 0
	for _, caller := range allowedCallers {
		if caller == "gno.land/r/other" {
			count++
		}
	}
	if count != 1 {
		t.Fatalf("caller was added %d times", count)
	}
}

func TestDryRunActionMovesNoFunds(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	updateConfig(MaxSingleOutflowKey, "1000ugnot", "g1owner")
	report := dryRun("AgentPayout", "g1recipient", 5000)
	if !strings.Contains(report, core.CodeMaxSingleOutflowExceeded) {
		t.Fatalf("dry run did not report the refusal: %q", report)
	}
	if total != 5000 {
		t.Fatalf("dry run moved funds: %d != 5000", total)
	}
	if payouts != 0 {
		t.Fatalf("dry run counted a payout: %d != 0", payouts)
	}
}

func TestDryRunActionReportsAllowance(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	report := dryRun("AgentPayout", "g1recipient", 1000)
	if !strings.Contains(report, `"allowed":true`) {
		t.Fatalf("dry run did not report the allowance: %q", report)
	}
}

func TestRender(t *testing.T) {
	reset()
	deposit("g1depositor", 5000)
	out := render()
	if !strings.Contains(out, "Lintel vault") {
		t.Fatalf("render is missing its title: %q", out)
	}
	if !strings.Contains(out, "5000ugnot") {
		t.Fatalf("render is missing the balance: %q", out)
	}
}

func TestCrossingWrapperRuns(cur realm, t *testing.T) {
	reset()
	Deposit(cross(cur), "g1depositor", 5000)
	if Total(cross(cur)) != 5000 {
		t.Fatalf("total: %d != 5000", Total(cross(cur)))
	}
	if out := Render(""); !strings.Contains(out, "Lintel vault") {
		t.Fatalf("render is missing its title: %q", out)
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
