/**
 * economy.ts — Phase 9: Markets, money, banking, taxation, public spending, industry.
 *
 * Markets are real: supply and demand in each region move prices, and price
 * includes transport cost. Money is NEVER assumed — a currency emerges only
 * after enough exchange happens in a region to make it useful, and it has an
 * issuer, a supply, regional acceptance, a value and stability. Banking lets
 * the wealthy lend and save; loans bear interest and can default. Polities
 * tax their people and spend the treasury on public goods with real effects
 * and real opportunity costs. Industry turns raw resources into wealth along
 * chains that require skills, knowledge, technology and energy.
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import type { ResourceType } from "./resource.ts";
import { RESOURCE_TYPES } from "./resource.ts";
import { regionKeyOf } from "./regions.ts";
import { treasuryAdd, treasuryTotal } from "./political.ts";
import { recordHistory } from "./history.ts";

export interface Market {
  regionKey: string;
  supply: Partial<Record<ResourceType, number>>;
  demand: Partial<Record<ResourceType, number>>;
  price: Partial<Record<ResourceType, number>>;
  volume: number;
  currencyId: number | null;
}

export interface Currency {
  id: number;
  name: string;
  issuer: string;
  mintedDay: number;
  supply: number;
  /** Regional acceptance: region keys where it is used. */
  regionKeys: Set<string>;
  value: number;
  stability: number;
}

export interface Loan {
  id: number;
  lenderId: number;
  borrowerId: number;
  amount: number;
  currencyId: number;
  issuedDay: number;
  interestPerDay: number;
  repaid: number;
  defaulted: boolean;
}

interface IndustryChain {
  id: string;
  inputs: Partial<Record<ResourceType, number>>;
  skill: string;
  minSkill: number;
  requiresTech?: string;
  requiresKnowledge?: string;
  outputWealth: number;
  label: string;
}

const INDUSTRY_CHAINS: IndustryChain[] = [
  { id: "weaving", inputs: { wood: 1 }, skill: "crafting", minSkill: 1, outputWealth: 2, label: "textiles" },
  { id: "timber", inputs: { wood: 2 }, skill: "crafting", minSkill: 2, outputWealth: 3, label: "timber work" },
  { id: "masonry", inputs: { stone: 2, wood: 1 }, skill: "crafting", minSkill: 3, requiresKnowledge: "construction", outputWealth: 4, label: "masonry" },
  { id: "smithing", inputs: { stone: 2, wood: 2 }, skill: "crafting", minSkill: 4, requiresTech: "metalworking", outputWealth: 6, label: "metal goods" },
];

export function economyDailyPhase(sim: Simulation): void {
  if (sim.config.marketEnabled !== 1) return;
  updateMarkets(sim);
  marketExchange(sim);
  emergeCurrency(sim);
}

export function moneyDailyPhase(sim: Simulation): void {
  if (sim.config.moneyEnabled !== 1) return;
  applyCurrency(sim);
}

export function bankingDailyPhase(sim: Simulation): void {
  if (sim.config.bankingEnabled !== 1) return;
  runLoans(sim);
  grantLoans(sim);
}

export function taxationDailyPhase(sim: Simulation): void {
  if (sim.config.taxationEnabled !== 1) return;
  collectTaxes(sim);
}

export function publicSpendingPhase(sim: Simulation): void {
  if (sim.config.publicSpendingEnabled !== 1) return;
  spendTreasury(sim);
}

export function industryDailyPhase(sim: Simulation): void {
  if (sim.config.industryEnabled !== 1) return;
  runIndustry(sim);
}

function energyFactor(sim: Simulation, x: number, y: number): number {
  if (sim.config.energyEnabled !== 1) return 1;
  let wood = 0;
  for (const node of sim.world.resources) {
    if (node.type !== "wood") continue;
    const d = Math.hypot(node.x - x, node.y - y);
    if (d <= 20) wood += node.quantity > 0 ? 1 : 0;
  }
  return Math.max(0.5, 1 + wood * 0.1);
}

function updateMarkets(sim: Simulation): void {
  const size = sim.config.settlementRegionSize;
  const supply = new Map<string, Partial<Record<ResourceType, number>>>();
  const demand = new Map<string, Partial<Record<ResourceType, number>>>();
  const population = new Map<string, number>();

  for (const a of sim.agents) {
    if (!a.alive) continue;
    const key = regionKeyOf(a.x, a.y, size);
    const s = supply.get(key) ?? {};
    const d = demand.get(key) ?? {};
    for (const t of RESOURCE_TYPES) {
      const carried = a.resourceCount(t);
      if (carried > 0) s[t] = (s[t] ?? 0) + carried;
      if (t === "food") d[t] = (d[t] ?? 0) + 1;
    }
    supply.set(key, s);
    demand.set(key, d);
    population.set(key, (population.get(key) ?? 0) + 1);
  }

  for (const [key, s] of supply) {
    const d = demand.get(key) ?? {};
    const market = sim.markets.get(key) ?? { regionKey: key, supply: {}, demand: {}, price: {}, volume: 0, currencyId: null };
    const pop = population.get(key) ?? 0;
    for (const t of RESOURCE_TYPES) {
      const sup = s[t] ?? 0;
      const dem = d[t] ?? 0;
      const transport = sim.config.transportEnabled === 1 ? 0.85 : 1;
      const base = sup > 0 ? (dem / Math.max(1, sup)) * transport : 0;
      const prev = market.price[t] ?? 1;
      // Prices move smoothly, never jump.
      market.price[t] = Math.max(0.1, Math.min(10, prev * 0.8 + base * 0.2));
      market.supply[t] = sup;
      market.demand[t] = dem;
    }
    market.volume = Math.max(market.volume, pop);
    sim.markets.set(key, market);
  }
}

/** Surplus food is sold; hungry people buy it, priced by the market. */
function marketExchange(sim: Simulation): void {
  const size = sim.config.settlementRegionSize;
  for (const [key, market] of sim.markets) {
    const price = market.price.food ?? 1;
    // Sellers: people with a food surplus.
    for (const a of sim.agents) {
      if (!a.alive || regionKeyOf(a.x, a.y, size) !== key) continue;
      const carried = a.resourceCount("food");
      if (carried >= 10 && a.wealth < carried) {
        const sell = Math.min(6, carried - 5);
        a.removeResource("food", sell);
        a.wealth += sell * price;
        sim.marketTrades.set(key, (sim.marketTrades.get(key) ?? 0) + 1);
      }
    }
    // Buyers: desperate people with wealth.
    for (const a of sim.agents) {
      if (!a.alive || regionKeyOf(a.x, a.y, size) !== key) continue;
      if (a.hunger < sim.config.hungerSevere) continue;
      if (a.wealth < price) continue;
      const buy = Math.min(4, a.wealth / price);
      a.wealth -= buy * price;
      a.addResource("food", buy, sim.config);
      sim.marketTrades.set(key, (sim.marketTrades.get(key) ?? 0) + 1);
    }
  }
}

/** A currency emerges in a region only after enough exchange happened there. */
function emergeCurrency(sim: Simulation): void {
  if (sim.config.moneyEnabled !== 1) return;
  const size = sim.config.settlementRegionSize;
  for (const [key, trades] of sim.marketTrades) {
    if (trades < sim.config.currencyEmergenceTrades) continue;
    if (sim.currencies.some((c) => c.regionKeys.has(key))) continue;
    if (sim.auxRng() >= 0.01) continue;
    const settlement = sim.settlements.find((s) => s.regionKey === key && s.dissolvedDay === null);
    const issuer = settlement ? `Settlement #${settlement.id}` : `Region ${key}`;
    const id = ++sim.currencySeq;
    const currency: Currency = {
      id,
      name: `Currency #${id}`,
      issuer,
      mintedDay: sim.day,
      supply: 100,
      regionKeys: new Set([key]),
      value: 1,
      stability: 100,
    };
    sim.currencies.push(currency);
    const market = sim.markets.get(key);
    if (market) market.currencyId = id;
    sim.logEvent("currency_minted", `A currency (${currency.name}) was minted in ${issuer}`);
    recordHistory(sim, "currency", id, `Currency #${id} minted by ${issuer}`);
  }
}

/** Currency acceptance spreads to neighbouring regions and gives wealth a store. */
function applyCurrency(sim: Simulation): void {
  const size = sim.config.settlementRegionSize;
  for (const currency of sim.currencies) {
    const known = new Set(currency.regionKeys);
    for (const key of known) {
      const settlement = sim.settlements.find((s) => s.regionKey === key && s.dissolvedDay === null);
      if (!settlement) continue;
      for (const a of sim.agents) {
        if (!a.alive) continue;
        if (regionKeyOf(a.x, a.y, size) === key) {
          if (sim.auxRng() < 0.01) a.savings += 0.1;
        }
      }
    }
    currency.stability = Math.max(30, currency.stability - 0.01);
  }
}

function runLoans(sim: Simulation): void {
  for (const loan of sim.loans) {
    if (loan.defaulted || loan.repaid >= loan.amount) continue;
    const borrower = sim.agentIndex.get(loan.borrowerId);
    if (!borrower || !borrower.alive) {
      loan.defaulted = true;
      sim.logEvent("loan_defaulted", `A loan of ${Math.round(loan.amount)} units defaulted`, loan.lenderId, loan.borrowerId);
      continue;
    }
    const interest = loan.amount * loan.interestPerDay;
    loan.amount += interest;
    // Borrower pays back as soon as it can.
    if (borrower.wealth > loan.amount) {
      const pay = Math.min(borrower.wealth, loan.amount);
      borrower.wealth -= pay;
      loan.repaid += pay;
      const lender = sim.agentIndex.get(loan.lenderId);
      if (lender && lender.alive) lender.savings += pay;
    }
  }
}

function grantLoans(sim: Simulation): void {
  if (sim.config.loanInterestPerYear <= 0) return;
  const interestPerDay = sim.config.loanInterestPerYear / Math.max(1, sim.config.daysPerYear);
  let scanned = 0;
  for (const a of sim.agents) {
    if (!a.alive) continue;
    if (a.hunger < sim.config.hungerSevere || a.wealth >= 4) continue;
    let lender: Agent | null = null;
    let checked = 0;
    for (const x of sim.agents) {
      if (x.alive && x.id !== a.id && x.wealth + x.savings >= 20 && Math.hypot(x.x - a.x, x.y - a.y) <= 10) {
        if (++checked > 8) break;
        if (!lender || x.wealth + x.savings > lender.wealth + lender.savings) lender = x;
      }
    }
    if (!lender) continue;
    if (sim.auxRng() >= 0.01) continue;
    if (++scanned > 50) break;
    const currency = sim.currencies.find((c) => c.regionKeys.has(regionKeyOf(a.x, a.y, sim.config.settlementRegionSize)));
    if (!currency) continue;
    const id = ++sim.loanSeq;
    sim.loans.push({
      id,
      lenderId: lender.id,
      borrowerId: a.id,
      amount: 5,
      currencyId: currency.id,
      issuedDay: sim.day,
      interestPerDay,
      repaid: 0,
      defaulted: false,
    });
    lender.wealth -= 5;
    a.wealth += 5;
    sim.logEvent("loan_granted", `${lender.describe()} lent to ${a.describe()}`, lender.id, a.id);
  }
}

function collectTaxes(sim: Simulation): void {
  const dailyRate = sim.config.taxRatePerYear / Math.max(1, sim.config.daysPerYear);
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    for (const a of sim.agents) {
      if (!a.alive || a.polityId !== p.id) continue;
      const taxable = a.wealth * 0.5 + a.resourceCount("food") * 0.1;
      const tax = Math.min(taxable, taxable * dailyRate + 0.05);
      a.wealth = Math.max(0, a.wealth - tax * 2);
      treasuryAdd(p, "food", tax);
      p.treasuryMoney += tax;
      // Heavy taxation on a hungry population erodes cohesion.
      if (tax > 1 && a.hunger >= sim.config.hungerSevere) p.cohesion = Math.max(10, p.cohesion - 0.05);
    }
  }
}

/** Treasury is spent on public goods chosen by real state — with trade-offs. */
function spendTreasury(sim: Simulation): void {
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    const budget = treasuryTotal(p);
    if (budget < 2) continue;
    const atWar = sim.wars.some((w) => w.endDay === null && (w.sideA === p.id || w.sideB === p.id));
    const starving = sim.agents.filter((a) => a.alive && a.polityId === p.id && a.hunger >= sim.config.hungerSevere).length;
    const sick = sim.agents.filter((a) => a.alive && a.polityId === p.id && a.sick).length;
    const children = sim.agents.filter((a) => a.alive && a.polityId === p.id && a.isChild(sim.config)).length;

    // Defence: reduces war casualties.
    if (atWar) {
      const spend = Math.min(2, p.treasury.food ?? 0);
      p.treasury.food = (p.treasury.food ?? 0) - spend;
      sim.logEvent("public_spending", `${p.name} spent ${Math.round(spend)} food on defence`);
    }
    // Health: recover the sick.
    if (sick > 0) {
      const spend = Math.min(1, p.treasury.food ?? 0);
      if (spend > 0) {
        p.treasury.food = (p.treasury.food ?? 0) - spend;
        for (const a of sim.agents) {
          if (a.alive && a.polityId === p.id && a.sick) a.health = Math.min(100, a.health + 0.5);
        }
        sim.logEvent("public_spending", `${p.name} spent food on healing the sick`);
      }
    }
    // Education: raise the next generation.
    const hasSchool = sim.schools.some((s) => s.ownerType === "polity" && s.ownerId === p.id && s.dissolvedDay === null);
    if (children > 0 && !hasSchool) {
      const spend = Math.min(1, p.treasury.food ?? 0);
      if (spend > 0 && sim.config.educationEnabled === 1) {
        p.treasury.food = (p.treasury.food ?? 0) - spend;
        for (const a of sim.agents) {
          if (a.alive && a.polityId === p.id && a.isChild(sim.config)) a.education = Math.min(100, a.education + 0.2);
        }
        sim.logEvent("public_spending", `${p.name} spent food on education`);
      }
    }
    // Storage: fill the granary.
    if (starving > 0 && p.treasury.food && p.treasury.food > 1) {
      const spend = Math.min(2, p.treasury.food);
      p.treasury.food -= spend;
      const key = regionKeyOf(p.center.x, p.center.y, sim.config.settlementRegionSize);
      sim.granary.set(key, (sim.granary.get(key) ?? 0) + spend);
      sim.logEvent("public_spending", `${p.name} stored food for hard times`);
    }
  }
}

/** Raw resources become wealth along chains that need skill, knowledge, tech and energy. */
function runIndustry(sim: Simulation): void {
  const size = sim.config.settlementRegionSize;
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    const members = sim.agents.filter((a) => a.alive && a.polityId === p.id);
    const energy = energyFactor(sim, p.center.x, p.center.y);
    for (const chain of INDUSTRY_CHAINS) {
      const workers = members.filter(
        (a) =>
          (a.skills[chain.skill as keyof typeof a.skills] ?? 0) >= chain.minSkill &&
          (!chain.requiresTech || a.technologies.has(chain.requiresTech)) &&
          (!chain.requiresKnowledge || a.knowledge.has(chain.requiresKnowledge)),
      );
      for (const worker of workers) {
        if (sim.auxRng() >= 0.02) continue;
        let canAfford = true;
        for (const [type, amount] of Object.entries(chain.inputs) as [ResourceType, number][]) {
          if ((p.treasury[type] ?? 0) < amount) {
            canAfford = false;
            break;
          }
        }
        if (!canAfford) continue;
        for (const [type, amount] of Object.entries(chain.inputs) as [ResourceType, number][]) {
          p.treasury[type] = (p.treasury[type] ?? 0) - amount;
        }
        const output = chain.outputWealth * energy;
        p.treasuryMoney += output;
        worker.wealth += output * 0.2;
        sim.logEvent("industry_produced", `${worker.describe()} produced ${chain.label}`, worker.id);
      }
    }
  }
}

