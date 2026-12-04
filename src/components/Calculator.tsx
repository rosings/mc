import { useEffect, useRef, useState } from "react";

type Op = "+" | "-" | "*" | "/";

function apply(a: number, b: number, op: Op): number {
  switch (op) {
    case "+": return a + b;
    case "-": return a - b;
    case "*": return a * b;
    case "/": return b === 0 ? NaN : a / b;
  }
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return "Error";
  return String(Math.round(n * 1e10) / 1e10);
}

/** Draggable four-function calculator styled after AnswerWrite's. */
export default function Calculator({ onClose }: { onClose: () => void }) {
  const [display, setDisplay] = useState("0");
  const [acc, setAcc] = useState<number | null>(null);
  const [op, setOp] = useState<Op | null>(null);
  const [fresh, setFresh] = useState(true);
  const [pos, setPos] = useState({ x: Math.max(20, window.innerWidth / 2 - 120), y: 220 });
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (drag.current) setPos({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy });
    };
    const up = () => (drag.current = null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, []);

  const digit = (d: string) => {
    if (fresh || display === "0" || display === "Error") setDisplay(d === "." ? "0." : d);
    else if (!(d === "." && display.includes("."))) setDisplay(display + d);
    setFresh(false);
  };
  const operator = (o: Op) => {
    const cur = parseFloat(display);
    if (acc !== null && op && !fresh) {
      const r = apply(acc, cur, op);
      setAcc(r);
      setDisplay(fmt(r));
    } else setAcc(cur);
    setOp(o);
    setFresh(true);
  };
  const equals = () => {
    if (acc === null || !op) return;
    setDisplay(fmt(apply(acc, parseFloat(display), op)));
    setAcc(null);
    setOp(null);
    setFresh(true);
  };
  const clear = () => {
    setDisplay("0");
    setAcc(null);
    setOp(null);
    setFresh(true);
  };
  const sqrt = () => {
    setDisplay(fmt(Math.sqrt(parseFloat(display))));
    setFresh(true);
  };

  const K = (label: string, cls: string, fn: () => void) => (
    <button type="button" className={`calc-btn ${cls}`} onClick={fn}>{label}</button>
  );

  return (
    <div
      id="calculator"
      style={{ left: pos.x, top: pos.y }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).tagName !== "BUTTON")
          drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
      }}
    >
      <button type="button" id="closer" aria-label="Close calculator" onClick={onClose}>×</button>
      <input type="text" id="display" value={display} disabled />
      <div className="calc-grid">
        {K("7", "num", () => digit("7"))}{K("8", "num", () => digit("8"))}{K("9", "num", () => digit("9"))}{K("+", "fn", () => operator("+"))}
        {K("4", "num", () => digit("4"))}{K("5", "num", () => digit("5"))}{K("6", "num", () => digit("6"))}{K("–", "fn", () => operator("-"))}
        {K("1", "num", () => digit("1"))}{K("2", "num", () => digit("2"))}{K("3", "num", () => digit("3"))}{K("x", "fn", () => operator("*"))}
        {K("0", "num", () => digit("0"))}{K(".", "num", () => digit("."))}{K("C", "clr", clear)}{K("/", "fn", () => operator("/"))}
        <button type="button" className="calc-btn eq" onClick={equals}>=</button>
        {K("√", "fn", sqrt)}
      </div>
    </div>
  );
}
