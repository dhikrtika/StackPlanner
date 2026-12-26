import { formatCardCost, formatPercent, formatShortCount, formatUSD } from "@/core/format";
import { targetSummary } from "@/core/targetSummary";
import { breakingPoint } from "../cost";
import { CheckIcon, OverIcon } from "../icons";
import { STATUS_STYLE } from "../nodes/parts";
import { cardName } from "../nodes/ShapeNode";
import { useCanvas } from "../storeContext";
import { useTraffic } from "../traffic";
import { AmountInput, useAmountErrors } from "./AmountInput";

function Verdict({ pass, size }: { pass: boolean; size: number }) {
  const Icon = pass ? CheckIcon : OverIcon;
  return <span className="flex text-ink" role="img" aria-label={pass ? "Pass" : "Fail"}><Icon size={size} /></span>;
}

function percentText(value: number, target: number | null, missed: boolean) {
  const shown = formatPercent(value);
  if (missed && target !== null && parseFloat(shown) <= target) {
    const precise = Number(value.toFixed(1));
    if (precise > target) return precise + "%";
    return ">" + Number(target.toFixed(3)) + "%";
  }
  return shown.length > 6 ? formatShortCount(value) + "%" : shown;
}

function costText(value: number, target: number | null, missed: boolean) {
  const price = formatCardCost(value);
  const shown = price.length > 9 ? "$" + formatShortCount(value) : price;
  if (missed && target !== null) {
    const limit = String(target).length > 7 ? "$" + formatShortCount(target) : formatCardCost(target);
    if (shown === limit) return ">" + shown;
  }
  return shown;
}

export function TargetFields() {
  const { result, cards } = useTraffic();
  const targets = useCanvas(s => s.targets);
  const setTargets = useCanvas(s => s.setTargets);
  const { messages, report } = useAmountErrors();
  const fullest = result?.fullestId ? cards.get(result.fullestId) : undefined;
  const value = fullest?.flow?.judgedPercent;
  const cost = result?.totalCost ?? 0;
  const blocked = !result || result.problems.some(p => p.kind === "cycle");
  const fields = [
    { key: "maxPercent", label: "Fullest part, max", symbol: "%", min: 1, max: 1000, id: "fullest",
      check: result?.targets.fullest, color: STATUS_STYLE[fullest?.status ?? "none"].text,
      title: value == null ? undefined : value + "%",
      text: value == null ? (blocked ? "No result" : "No limit")
        : percentText(value, targets.maxPercent, result?.targets.fullest?.pass === false) },
    { key: "maxCost", label: "Monthly cost, max", symbol: "$", min: 0, max: 1_000_000_000, id: "total-cost",
      check: result?.targets.cost, color: "text-ink",
      title: result && !result.uncertainCost ? formatUSD(cost) : undefined,
      text: !result || result.uncertainCost ? "No result" : costText(cost, targets.maxCost, result.targets.cost?.pass === false) },
  ] as const;
  return (
    <div className="ml-[3px] grid w-[340px] grid-cols-2 content-start gap-y-2">
      {fields.map(field => (
        <div key={field.key}>
          <p className="text-xs font-medium text-muted">{field.label}</p>
          <div className="mt-[5px] flex items-center gap-[9px]">
            <AmountInput label={field.label} value={targets[field.key]} min={field.min} max={field.max}
              target={field.symbol} report={report} onCommit={next => setTargets({ [field.key]: next })}
              className="h-9 w-[76px] rounded border border-control bg-surface px-1.5 text-field text-ink focus:border-ink" />
            <div className="flex items-center gap-[5px] whitespace-nowrap text-xs font-medium">
              {field.check && <Verdict pass={field.check.pass} size={13} />}
              <span data-testid={field.id} className={field.color}><span title={field.title}>{field.text}</span></span>
            </div>
          </div>
        </div>
      ))}
      {messages}
    </div>
  );
}

export function TargetResults() {
  const { result, cards } = useTraffic();
  const first = result?.firstToBreak;
  const data = useCanvas(s => first && s.nodes.find(n => n.id === first.id)?.data);
  const { maxCost, maxPercent } = useCanvas(s => s.targets);
  const cycle = result?.problems.some(p => p.kind === "cycle");
  const checks: (boolean | null)[] = [];
  if (maxPercent !== null && (cycle || !result || result.fullestId)) checks.push(result?.targets.fullest?.pass ?? null);
  if (maxCost !== null) checks.push(result?.targets.cost?.pass ?? null);
  const { headline, warning } = targetSummary(checks, result?.singlePoints.length ?? 0);
  const name = first && data && !cycle ? cardName(data, !!cards.get(first.id)?.configured) : "";
  const line = cycle ? "Some parts are in or behind a circle of lines."
    : first ? `breaks first, ${breakingPoint(first.breaksAt, "at ")}.`
    : result?.fullestId ? "No part reaches its limit." : "No part has a limit yet.";
  return (
    <div className="min-w-0 border-t border-line pt-1 min-[1360px]:mt-0.5 min-[1360px]:h-[76px] min-[1360px]:border-t-0 min-[1360px]:border-l min-[1360px]:pt-0 min-[1360px]:pl-[23px] min-[1440px]:pr-[126px]">
      <div aria-live="polite" aria-atomic="true">
        {!cards.size ? <p className="text-total">Add a part to see a result.</p> : <>
          <div className="flex items-center gap-2 text-total">
            {checks.includes(false) ? <Verdict pass={false} size={24} /> :
              checks.length > 0 && !checks.includes(null) && <Verdict pass size={24} />}
            <span>{headline}</span>
          </div>
          <p className="mt-px flex whitespace-nowrap text-body" title={name ? name + " " + line : line}>
            {name && <bdi className="mr-[3px] truncate">{name}</bdi>}{" "}{line}
          </p>
        </>}
      </div>
      {cards.size > 0 && <p className="mt-1 text-xs text-muted">{cycle ? "Weak points can't be checked." : warning} An estimate, not a load test.</p>}
    </div>
  );
}
