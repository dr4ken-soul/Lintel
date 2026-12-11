package treasury

import (
	"strings"
	"testing"

	core "gno.land/p/deployer/lintel"
	policy "gno.land/r/deployer/lintel"
)

const (
	// Every test uses its own agent address: the statute of the policy
	// realm is global state and is keyed by agent, so a distinct agent
	// keeps the tests apart.
	capAgent      = address("g1capagent")
	allowAgent    = address("g1allowagent")
	blockAgent    = address("g1blockagent")
	outflowAgent  = address("g1outflowagent")
	reserveAgent  = address("g1reserveagent")
	callerAgent   = address("g1calleragent")
	rebalanceAg   = address("g1rebalanceagent")
	rebalanceIns  = address("g1rebalanceinsufficient")
	dryRunAgent   = address("g1dryrunagent")
	dryRunAllowAg = address("g1dryrunallowed")
	plainAgent    = address("g1plainagent")
	testAgent     = address("g1testagent")
	emptyRecipAg  = address("g1emptyrecipientagent")
	amountAgent   = address("g1amountagent")

	testPayee  = address("g1payee")
	testIntrud = address("g1intruder")
)

// reset clears the state of the vault so every test starts from the same
// place.
func reset() {
	total = 0
	buckets = map[string]int64{
		AvailableBucket: 0,
		ReserveBucket:   0,
	}
	allowedCallers = nil
	blockedFunctions = nil
	maxSingleOutflow = 0
	reserveFloorBps = 0
	rebalanceEnabled = false
	owner = ""
	agentSessionAddr = ""
	lastDepositor = ""
	payouts = 0
	deposits = 0
}

// registerStatute registers a clause of the statute of the test agent in the
// policy realm.
func registerStatute(cur realm, agent address, id string, kind string, maxAmount int64, recipients string, blocked string) string {
	return policy.RegisterClause(
		cross(cur),
		TreasuryRealmPath,
		agent,
		id,
		"Clause "+id,
		kind,
		maxAmount,
		0,
		0,
		0,
		recipients,
		blocked,
		false,
		"source of "+id,
	)
}

func TestDepositCreditsTheVault(cur realm, t *testing.T) {
	reset()
	if got := deposit(cur, testAgent, 5000); got != 5000 {
		t.Fatalf("total after deposit: %d != 5000", got)
	}
	if got := deposit(cur, testAgent, 1000); got != 6000 {
		t.Fatalf("total after second deposit: %d != 6000", got)
	}
	if buckets[AvailableBucket] != 6000 {
		t.Fatalf("available bucket: %d != 6000", buckets[AvailableBucket])
	}
	if deposits != 2 {
		t.Fatalf("deposits: %d != 2", deposits)
	}
	if lastDepositor != testAgent.String() {
		t.Fatalf("last depositor: %q", lastDepositor)
	}
}

func TestDepositRejectsNonPositive(cur realm, t *testing.T) {
	reset()
	if _, ok := capturePanic(func() { deposit(cur, testAgent, 0) }); !ok {
		t.Fatal("expected a panic")
	}
	if _, ok := capturePanic(func() { deposit(cur, testAgent, -1) }); !ok {
		t.Fatal("expected a panic")
	}
	if total != 0 {
		t.Fatalf("funds moved despite the refusal: %d", total)
	}
}

func TestAgentPayoutMovesFunds(cur realm, t *testing.T) {
	reset()
	registerStatute(cur, plainAgent, "plain", "AmountLimit", 1000000, "", "")
	deposit(cur, plainAgent, 5000)
	receipt := payout(cur, plainAgent, testPayee, 1200)
	if !strings.Contains(receipt, testPayee.String()) {
		t.Fatalf("the receipt does not name the recipient: %q", receipt)
	}
	if !strings.Contains(receipt, "1200") {
		t.Fatalf("the receipt does not carry the amount: %q", receipt)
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

func TestAgentPayoutIsCheckedAgainstTheStatute(cur realm, t *testing.T) {
	reset()
	registerStatute(cur, capAgent, "cap", "AmountLimit", 1000, "", "")
	deposit(cur, capAgent, 5000)
	message, ok := capturePanic(func() { payout(cur, capAgent, testPayee, 2000) })
	if !ok {
		t.Fatal("expected a panic")
	}
	want := core.HaltPrefix + "cap:" + core.CodeMaxSingleOutflowExceeded + ":"
	if !strings.HasPrefix(message, want) {
		t.Fatalf("halt message %q does not start with %q", message, want)
	}
	if total != 5000 {
		t.Fatalf("funds moved despite the refusal: %d != 5000", total)
	}
	if payouts != 0 {
		t.Fatalf("the refusal was counted as a payout: %d", payouts)
	}
}

func TestAgentPayoutIsCheckedAgainstTheRecipientAllowlist(cur realm, t *testing.T) {
	reset()
	registerStatute(cur, allowAgent, "allow", "RecipientAllowlist", 0, testPayee.String(), "")
	deposit(cur, allowAgent, 5000)
	message, ok := capturePanic(func() { payout(cur, allowAgent, testIntrud, 100) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeUnlistedRecipient) {
		t.Fatalf("unexpected message: %q", message)
	}
	if total != 5000 {
		t.Fatalf("funds moved despite the refusal: %d != 5000", total)
	}
}

func TestAgentPayoutIsCheckedAgainstTheBlockedFunctions(cur realm, t *testing.T) {
	reset()
	registerStatute(cur, blockAgent, "block", "FunctionLock", 0, "", "AgentPayout")
	deposit(cur, blockAgent, 5000)
	message, ok := capturePanic(func() { payout(cur, blockAgent, testPayee, 100) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeBlockedFunction) {
		t.Fatalf("unexpected message: %q", message)
	}
}

func TestAgentPayoutRefusesOversizedPayout(cur realm, t *testing.T) {
	reset()
	deposit(cur, outflowAgent, 5000)
	updateConfig(outflowAgent, outflowAgent, MaxSingleOutflowKey, "1000ugnot", false)
	message, ok := capturePanic(func() { payout(cur, outflowAgent, testPayee, 2000) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeMaxSingleOutflowExceeded) {
		t.Fatalf("unexpected message: %q", message)
	}
}

func TestAgentPayoutRefusesReserveFloorBreach(cur realm, t *testing.T) {
	reset()
	deposit(cur, reserveAgent, 5000)
	updateConfig(reserveAgent, reserveAgent, ReserveFloorKey, "8000", false)
	message, ok := capturePanic(func() { payout(cur, reserveAgent, testPayee, 2000) })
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

func TestAgentPayoutRefusesAnUnknownCaller(cur realm, t *testing.T) {
	reset()
	deposit(cur, callerAgent, 5000)
	updateConfig(callerAgent, callerAgent, AllowedCallersKey, "g1trusted", false)
	message, ok := capturePanic(func() { payout(cur, callerAgent, testPayee, 100) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeUnauthorizedRealmHop) {
		t.Fatalf("unexpected message: %q", message)
	}
	if !strings.HasPrefix(message, core.HaltPrefix) {
		t.Fatalf("the message is not a canonical halt: %q", message)
	}
}

func TestAgentPayoutRefusesEmptyRecipient(cur realm, t *testing.T) {
	reset()
	deposit(cur, emptyRecipAg, 5000)
	if _, ok := capturePanic(func() { payout(cur, emptyRecipAg, address(""), 100) }); !ok {
		t.Fatal("expected a panic")
	}
}

func TestAgentPayoutRefusesNonPositiveAmount(cur realm, t *testing.T) {
	reset()
	deposit(cur, amountAgent, 5000)
	if _, ok := capturePanic(func() { payout(cur, amountAgent, testPayee, 0) }); !ok {
		t.Fatal("expected a panic")
	}
	if _, ok := capturePanic(func() { payout(cur, amountAgent, testPayee, -1) }); !ok {
		t.Fatal("expected a panic")
	}
}

func TestAgentRebalance(cur realm, t *testing.T) {
	reset()
	registerStatute(cur, rebalanceAg, "rebalance", "AmountLimit", 1000000, "", "")
	deposit(cur, rebalanceAg, 5000)
	message, ok := capturePanic(func() { rebalance(cur, rebalanceAg, AvailableBucket, ReserveBucket, 1000) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeBlockedFunction) {
		t.Fatalf("unexpected message: %q", message)
	}

	updateConfig(rebalanceAg, rebalanceAg, RebalanceEnabledKey, "true", false)
	rebalance(cur, rebalanceAg, AvailableBucket, ReserveBucket, 1000)
	if buckets[ReserveBucket] != 1000 {
		t.Fatalf("reserve bucket: %d != 1000", buckets[ReserveBucket])
	}
	if buckets[AvailableBucket] != 4000 {
		t.Fatalf("available bucket: %d != 4000", buckets[AvailableBucket])
	}
	if total != 5000 {
		t.Fatalf("the rebalance changed the total: %d != 5000", total)
	}
}

func TestAgentRebalanceRefusesInsufficientBucket(cur realm, t *testing.T) {
	reset()
	registerStatute(cur, rebalanceIns, "rebalance", "AmountLimit", 1000000, "", "")
	deposit(cur, rebalanceIns, 5000)
	updateConfig(rebalanceIns, rebalanceIns, RebalanceEnabledKey, "true", false)
	message, ok := capturePanic(func() { rebalance(cur, rebalanceIns, ReserveBucket, AvailableBucket, 1000) })
	if !ok {
		t.Fatal("expected a panic")
	}
	if !strings.Contains(message, core.CodeReserveFloorBreach) {
		t.Fatalf("unexpected message: %q", message)
	}
}

func TestAgentUpdateConfigOwnership(cur realm, t *testing.T) {
	reset()
	updateConfig(outflowAgent, outflowAgent, MaxSingleOutflowKey, "1000ugnot", false)
	if maxSingleOutflow != 1000 {
		t.Fatalf("max single outflow: %d != 1000", maxSingleOutflow)
	}
	if owner != outflowAgent.String() {
		t.Fatalf("owner: %q", owner)
	}
	if _, ok := capturePanic(func() { updateConfig(address("g1other"), address("g1other"), MaxSingleOutflowKey, "2000ugnot", false) }); !ok {
		t.Fatal("expected a panic for a foreign owner")
	}
	if _, ok := capturePanic(func() { updateConfig(outflowAgent, outflowAgent, "unknown_key", "x", false) }); !ok {
		t.Fatal("expected a panic for an unknown key")
	}
}

func TestAgentUpdateConfigAppendsUniqueCallers(cur realm, t *testing.T) {
	reset()
	updateConfig(callerAgent, callerAgent, AllowedCallersKey, "g1trusted", false)
	updateConfig(callerAgent, callerAgent, AllowedCallersKey, "g1trusted", false)
	count := 0
	for _, caller := range allowedCallers {
		if caller == "g1trusted" {
			count++
		}
	}
	if count != 1 {
		t.Fatalf("the caller was added %d times", count)
	}
}

func TestDryRunActionMovesNoFunds(cur realm, t *testing.T) {
	reset()
	registerStatute(cur, dryRunAgent, "cap", "AmountLimit", 1000, "", "")
	deposit(cur, dryRunAgent, 5000)
	report := dryRun(cur, dryRunAgent, "AgentPayout", testPayee, 5000, "")
	if !strings.Contains(report, core.CodeMaxSingleOutflowExceeded) {
		t.Fatalf("the dry run did not report the refusal: %q", report)
	}
	if !strings.Contains(report, `"allowed":false`) {
		t.Fatalf("the dry run did not report the refusal: %q", report)
	}
	if total != 5000 {
		t.Fatalf("the dry run moved funds: %d != 5000", total)
	}
	if payouts != 0 {
		t.Fatalf("the dry run counted a payout: %d != 0", payouts)
	}
}

func TestDryRunActionReportsAllowance(cur realm, t *testing.T) {
	reset()
	registerStatute(cur, dryRunAllowAg, "allow", "AmountLimit", 1000000, "", "")
	deposit(cur, dryRunAllowAg, 5000)
	report := dryRun(cur, dryRunAllowAg, "AgentPayout", testPayee, 1000, "memo")
	if !strings.Contains(report, `"allowed":true`) {
		t.Fatalf("the dry run did not report the allowance: %q", report)
	}
	if !strings.Contains(report, `"argExtra":"memo"`) {
		t.Fatalf("the dry run did not expose argExtra: %q", report)
	}
	if !strings.Contains(report, "result=ALLOWED") {
		t.Fatalf("the dry run did not carry the statute row: %q", report)
	}
}

func TestDryRunActionFailsClosedWithoutStatute(cur realm, t *testing.T) {
	reset()
	report := dryRun(cur, address("g1nostatuteagent"), "AgentPayout", testPayee, 1000, "")
	if !strings.Contains(report, `"allowed":false`) {
		t.Fatalf("the dry run did not fail closed: %q", report)
	}
	if !strings.Contains(report, `"code":"NO_STATUTE_REGISTERED"`) {
		t.Fatalf("the dry run did not expose the canonical no-statute code: %q", report)
	}
	if !strings.Contains(report, `"reason":"no statute registered for agent"`) {
		t.Fatalf("the dry run did not expose the canonical no-statute reason: %q", report)
	}
}

func TestPolicyRejectsDirectUserMutationAndAcceptsProtectedRealm(cur realm, t *testing.T) {
	reset()
	agent := address("g1protectedagent")
	registerStatute(cur, agent, "allow", "AmountLimit", 1000000, "", "")

	before := policy.GetStatsJSON()
	testing.SetRealm(testing.NewUserRealm(testAgent))
	ok, message := policy.CheckAndRecordResult(cross(cur), agent, "AgentPayout", testPayee, 100, 1000, "")
	if ok {
		t.Fatal("a direct user mutated policy state")
	}
	if !strings.Contains(message, policy.CodeUnauthorizedPolicyMutation) {
		t.Fatalf("unexpected direct-user refusal: %q", message)
	}
	afterRejected := policy.GetStatsJSON()
	if afterRejected != before {
		t.Fatalf("the direct-user refusal mutated policy state: before=%s after=%s", before, afterRejected)
	}

	testing.SetRealm(testing.NewCodeRealm(TreasuryRealmPath))
	ok, message = policy.CheckAndRecordResult(cross(cur), agent, "AgentPayout", testPayee, 100, 1000, "")
	if !ok {
		t.Fatalf("the protected realm was rejected: %s", message)
	}
	afterAllowed := policy.GetStatsJSON()
	if afterAllowed == before {
		t.Fatal("the protected realm did not record the allowed crossing")
	}
}

func TestAuthorizedAgentSessionCanUpdateConfigAfterStatuteAllows(cur realm, t *testing.T) {
	reset()
	ownerAddr := address("g1configowner")
	agent := address("g1configagent")
	registerStatute(cur, agent, "config-allow", "AmountLimit", 1000000, "", "")
	owner = ownerAddr.String()
	agentSessionAddr = agent.String()

	testing.SetRealm(testing.NewUserRealm(agent))
	if got := AgentUpdateConfig(cross(cur), agent, MaxSingleOutflowKey, "1000ugnot"); got != "ok" {
		t.Fatalf("the authorized session update returned %q", got)
	}
	if maxSingleOutflow != 1000 {
		t.Fatalf("the authorized session update did not apply: %d", maxSingleOutflow)
	}
}

func TestAgentUpdateConfigDistinguishesOwnerFromAgentSession(cur realm, t *testing.T) {
	reset()
	ownerAddr := address("g1configowner")
	agent := address("g1configagent")
	registerStatute(cur, agent, "config-lock", "FunctionLock", 0, "", "AgentUpdateConfig")
	owner = ownerAddr.String()
	agentSessionAddr = agent.String()

	testing.SetRealm(testing.NewUserRealm(ownerAddr))
	if got := AgentUpdateConfig(cross(cur), agent, MaxSingleOutflowKey, "1000ugnot"); got != "ok" {
		t.Fatalf("the owner update returned %q", got)
	}
	if maxSingleOutflow != 1000 {
		t.Fatalf("the owner update did not apply: %d", maxSingleOutflow)
	}

	testing.SetRealm(testing.NewCodeRealm(TreasuryRealmPath))
	message, panicked := capturePanic(func() {
		assertStatute(cur, agent, "AgentUpdateConfig", agent, 0)
	})
	if !panicked {
		t.Fatal("the agent session was allowed to update the configuration")
	}
	if !strings.Contains(message, core.CodeBlockedFunction) {
		t.Fatalf("unexpected agent-session refusal: %q", message)
	}
	if maxSingleOutflow != 1000 {
		t.Fatalf("the blocked agent update mutated the configuration: %d", maxSingleOutflow)
	}
}

func TestRender(cur realm, t *testing.T) {
	reset()
	deposit(cur, testAgent, 5000)
	out := render()
	if !strings.Contains(out, "Lintel vault") {
		t.Fatalf("the render is missing its title: %q", out)
	}
	if !strings.Contains(out, "5000") {
		t.Fatalf("the render is missing the balance: %q", out)
	}
}

func TestCrossingWrapperRuns(cur realm, t *testing.T) {
	reset()
	Deposit(cross(cur), testAgent, 5000)
	if total != 5000 {
		t.Fatalf("total: %d != 5000", total)
	}
	if out := Render(""); !strings.Contains(out, "Lintel vault") {
		t.Fatalf("the render is missing its title: %q", out)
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
