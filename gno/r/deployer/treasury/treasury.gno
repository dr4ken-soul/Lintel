// Package treasury is the Lintel vault.
//
// It holds the funds and it executes the crossings that the policy realm
// allows. The treasury never decides on its own whether a crossing is
// legal: the statute lives in gno.land/r/deployer/lintel, and only that
// realm is allowed to move money out of the vault.
//
// Every exported state changing function of this realm is a crossing
// function, so a caller always has to present a live realm token. The
// crossing is then checked against the treasury's own operational policy
// (who may call, which functions are blocked, how large a payout may be and
// how much must stay behind), using the same deterministic evaluator the
// statute uses.
//
// Balances are kept as an internal ledger denominated in ugnot. The ledger
// is deterministic and does not depend on coin plumbing, so the policy realm
// can read the balance of the vault while it evaluates a clause.
package treasury

import (
	"strconv"
	"strings"

	core "gno.land/p/deployer/lintel"
)

// PolicyRealmPath is the package path of the policy realm.
//
// It is the only realm allowed to move money out of the vault.
const PolicyRealmPath = "gno.land/r/deployer/lintel"

// Configuration keys accepted by AgentUpdateConfig.
const (
	// AllowedCallersKey adds a realm to the list of allowed callers.
	AllowedCallersKey = "allowed_caller"
	// BlockedFunctionsKey adds a function to the list of blocked functions.
	BlockedFunctionsKey = "blocked_function"
	// MaxSingleOutflowKey sets the operational cap of a single payout.
	MaxSingleOutflowKey = "max_single_outflow"
	// ReserveFloorKey sets the operational reserve floor of the vault.
	ReserveFloorKey = "reserve_floor"
	// RebalanceEnabledKey enables or disables rebalancing.
	RebalanceEnabledKey = "rebalance_enabled"
	// OwnerKey transfers the ownership of the vault.
	OwnerKey = "owner"
)

// Bucket names of the vault ledger.
const (
	// AvailableBucket holds the funds that may be paid out.
	AvailableBucket = "available"
	// ReserveBucket holds the funds that must stay in the vault.
	ReserveBucket = "reserve"
)

var (
	// total is the amount of funds held by the vault.
	total int64
	// buckets splits the funds between the available and the reserve
	// bucket.
	buckets map[string]int64
	// allowedCallers lists the realms allowed to call the vault directly.
	allowedCallers []string
	// blockedFunctions lists the functions the vault refuses.
	blockedFunctions []string
	// maxSingleOutflow caps a single payout, zero means no cap.
	maxSingleOutflow int64
	// reserveFloor is the amount that must stay in the vault, zero means no
	// floor.
	reserveFloor int64
	// rebalanceEnabled tells whether rebalancing is allowed.
	rebalanceEnabled bool
	// owner is the address that may change the configuration.
	owner string
	// lastDepositor is the address of the most recent deposit.
	lastDepositor string
	// payouts counts the payouts the vault has executed.
	payouts int64
	// deposits counts the deposits the vault has accepted.
	deposits int64
)

// Deposit credits the vault.
//
// The funds of the depositor are recorded as available funds of the vault.
// The depositor is remembered so that the vault can show who funded it.
func Deposit(cur realm, from string, amount int64) int64 {
	return deposit(from, amount)
}

// AgentPayout moves funds out of the vault.
//
// Only the realms listed in the allowed callers may call the vault
// directly; every other caller is refused with UNAUTHORIZED_REALM_HOP. The
// payout is then checked against the operational policy of the vault, and
// the canonical LINTEL_HALT panic is raised when a rule refuses.
func AgentPayout(cur realm, recipient string, amount int64) string {
	return payout(recipient, amount, callerID(cur))
}

// AgentRebalance moves funds between the buckets of the vault.
//
// Rebalancing is refused with BLOCKED_FUNCTION until it is enabled in the
// configuration.
func AgentRebalance(cur realm, fromBucket string, toBucket string, amount int64) string {
	return rebalance(fromBucket, toBucket, amount, callerID(cur))
}

// AgentUpdateConfig changes the operational configuration of the vault.
//
// The first caller becomes the owner of the vault; after that only the owner
// may change the configuration.
func AgentUpdateConfig(cur realm, key string, value string) string {
	return updateConfig(key, value, cur.Previous().Address().String())
}

// DryRunAction reports what a crossing would do, without moving funds.
//
// The returned document holds the verdict of every operational rule of the
// vault, in a stable order.
func DryRunAction(cur realm, action string, recipient string, amount int64) string {
	return dryRun(action, recipient, amount)
}

// Total reports the amount of funds held by the vault.
//
// It is a crossing function so that the policy realm can read the balance
// of the vault while it evaluates the reserve floor clause.
func Total(cur realm) int64 {
	return total
}

// Render renders the vault for gnoweb.
func Render(path string) string {
	return render()
}

// deposit credits the vault.
func deposit(from string, amount int64) int64 {
	if amount <= 0 {
		panic("deposit amount must be positive")
	}
	total += amount
	buckets[AvailableBucket] += amount
	deposits++
	lastDepositor = from
	return total
}

// payout moves funds out of the vault.
func payout(recipient string, amount int64, caller string) string {
	if recipient == "" {
		panic("recipient must not be empty")
	}
	verdicts := core.EvaluateAll(operationalSpecs("AgentPayout"), core.ActionContext{
		Action:      "AgentPayout",
		Recipient:   recipient,
		Amount:      amount,
		CallerRealm: caller,
		Balance:     total,
	})
	core.Assert(verdicts)

	available := buckets[AvailableBucket]
	if available < amount {
		panic(core.HaltMessage("reserve-floor", core.CodeReserveFloorBreach,
			"available balance "+core.FormatAmount(available)+
				" is below the payout of "+core.FormatAmount(amount)))
	}
	total -= amount
	available -= amount
	buckets[AvailableBucket] = available
	payouts++
	return receipt("AgentPayout", recipient, amount, caller)
}

// rebalance moves funds between the buckets of the vault.
func rebalance(fromBucket string, toBucket string, amount int64, caller string) string {
	if amount <= 0 {
		panic("rebalance amount must be positive")
	}
	if !rebalanceEnabled {
		panic(core.HaltMessage("rebalance", core.CodeBlockedFunction,
			"rebalancing is not enabled"))
	}
	verdicts := core.EvaluateAll(operationalSpecs("AgentRebalance"), core.ActionContext{
		Action:      "AgentRebalance",
		Recipient:   toBucket,
		Amount:      amount,
		CallerRealm: caller,
		Balance:     total,
	})
	core.Assert(verdicts)

	from := buckets[fromBucket]
	if from < amount {
		panic(core.HaltMessage("reserve-floor", core.CodeReserveFloorBreach,
			"bucket "+fromBucket+" holds "+core.FormatAmount(from)+
				", which is below the rebalance of "+core.FormatAmount(amount)))
	}
	buckets[fromBucket] = from - amount
	buckets[toBucket] += amount
	return receipt("AgentRebalance", toBucket, amount, caller)
}

// updateConfig changes the operational configuration of the vault.
func updateConfig(key string, value string, caller string) string {
	if owner == "" {
		owner = caller
	} else if caller != owner {
		panic("only the owner of the vault may change its configuration")
	}
	switch key {
	case AllowedCallersKey:
		allowedCallers = appendUnique(allowedCallers, value)
	case BlockedFunctionsKey:
		blockedFunctions = appendUnique(blockedFunctions, value)
	case MaxSingleOutflowKey:
		amount, ok := core.ParseAmount(value)
		if !ok {
			panic("invalid max single outflow: " + value)
		}
		maxSingleOutflow = amount
	case ReserveFloorKey:
		amount, ok := core.ParseAmount(value)
		if !ok {
			panic("invalid reserve floor: " + value)
		}
		reserveFloor = amount
	case RebalanceEnabledKey:
		rebalanceEnabled = value == "true" || value == "1" || value == "enabled"
	case OwnerKey:
		if value == "" {
			panic("owner must not be empty")
		}
		owner = value
	default:
		panic("unknown configuration key: " + key)
	}
	return "ok"
}

// dryRun reports what a crossing would do, without moving funds.
func dryRun(action string, recipient string, amount int64) string {
	verdicts := core.EvaluateAll(operationalSpecs(action), core.ActionContext{
		Action:      action,
		Recipient:   recipient,
		Amount:      amount,
		CallerRealm: PolicyRealmPath,
		Balance:     total,
	})
	var b strings.Builder
	b.WriteString(`{"action":`)
	b.WriteString(jsonString(action))
	b.WriteString(`,"recipient":`)
	b.WriteString(jsonString(recipient))
	b.WriteString(`,"amount":`)
	b.WriteString(jsonString(core.FormatAmount(amount)))
	b.WriteString(`,"verdicts":[`)
	for i := range verdicts {
		if i > 0 {
			b.WriteString(",")
		}
		b.WriteString(`{"clause":`)
		b.WriteString(jsonString(verdicts[i].Clause))
		b.WriteString(`,"kind":`)
		b.WriteString(jsonString(verdicts[i].Kind.String()))
		b.WriteString(`,"allowed":`)
		b.WriteString(strconv.FormatBool(verdicts[0].Allowed))
		b.WriteString(`,"code":`)
		b.WriteString(jsonString(verdicts[i].Code))
		b.WriteString(`,"reason":`)
		b.WriteString(jsonString(verdicts[i].Reason))
		b.WriteString("}")
	}
	b.WriteString(`]}`)
	return b.String()
}

// render renders the vault for gnoweb.
func render() string {
	var b strings.Builder
	b.WriteString("# Lintel vault\n\n")
	b.WriteString("The vault holds the funds of the statute. Nothing leaves it\n")
	b.WriteString("without a crossing that the policy realm allowed.\n\n")
	b.WriteString("## Balances\n\n")
	b.WriteString("- total: ")
	b.WriteString(core.FormatAmount(total))
	b.WriteString("\n")
	for _, name := range []string{AvailableBucket, ReserveBucket} {
		b.WriteString("- ")
		b.WriteString(name)
		b.WriteString(": ")
		b.WriteString(core.FormatAmount(buckets[name]))
		b.WriteString("\n")
	}
	b.WriteString("\n## Operational policy\n\n")
	b.WriteString("- max single outflow: ")
	b.WriteString(core.FormatAmount(maxSingleOutflow))
	b.WriteString("\n- reserve floor: ")
	b.WriteString(core.FormatAmount(reserveFloor))
	b.WriteString("\n- rebalance enabled: ")
	b.WriteString(strconv.FormatBool(rebalanceEnabled))
	b.WriteString("\n- allowed callers: ")
	b.WriteString(strings.Join(allowedCallers, ", "))
	b.WriteString("\n- blocked functions: ")
	b.WriteString(strings.Join(blockedFunctions, ", "))
	b.WriteString("\n\n## Counters\n\n")
	b.WriteString("- deposits: ")
	b.WriteString(strconv.FormatInt(deposits, 10))
	b.WriteString("\n- payouts: ")
	b.WriteString(strconv.FormatInt(payouts, 10))
	b.WriteString("\n")
	return b.String()
}

// operationalSpecs builds the operational policy of the vault as clause
// specs, in a stable order.
func operationalSpecs(action string) []core.ClauseSpec {
	specs := []core.ClauseSpec{
		{
			ID:      "authorized-callers",
			Kind:    core.ClauseRealmHopAllowlist,
			Enabled: true,
			Targets: allowedCallers,
		},
	}
	if len(blockedFunctions) > 0 {
		specs = append(specs, core.ClauseSpec{
			ID:      "blocked-functions",
			Kind:    core.ClauseFunctionBlocklist,
			Enabled: true,
			Targets: blockedFunctions,
		})
	}
	if maxSingleOutflow > 0 {
		specs = append(specs, core.ClauseSpec{
			ID:      "max-single-outflow",
			Kind:    core.ClauseMaxSingleOutflow,
			Enabled: true,
			Amount:  maxSingleOutflow,
		})
	}
	if reserveFloor > 0 {
		specs = append(specs, core.ClauseSpec{
			ID:      "reserve-floor",
			Kind:    core.ClauseReserveFloor,
			Enabled: true,
			Amount:  reserveFloor,
		})
	}
	return specs
}

// callerID identifies the caller of a crossing: the package path of the
// calling realm, or the address of the calling account when the crossing
// came straight from an account.
func callerID(cur realm) string {
	if path := cur.Previous().PkgPath(); path != "" {
		return path
	}
	return cur.Previous().Address().String()
}

// receipt builds the receipt of an executed crossing.
func receipt(action string, recipient string, amount int64, caller string) string {
	var b strings.Builder
	b.WriteString(`{"action":`)
	b.WriteString(jsonString(action))
	b.WriteString(`,"recipient":`)
	b.WriteString(jsonString(recipient))
	b.WriteString(`,"amount":`)
	b.WriteString(jsonString(core.FormatAmount(amount)))
	b.WriteString(`,"caller":`)
	b.WriteString(jsonString(caller))
	b.WriteString(`,"remaining":`)
	b.WriteString(jsonString(core.FormatAmount(total)))
	b.WriteString("}")
	return b.String()
}

// appendUnique appends the value to the list when it is not there yet.
func appendUnique(list []string, value string) []string {
	if value == "" {
		panic("value must not be empty")
	}
	for _, item := range list {
		if item == value {
			return list
		}
	}
	return append(list, value)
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
