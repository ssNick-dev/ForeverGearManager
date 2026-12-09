import { useEffect, useMemo, useState } from "react";
import { crossCheck, summarizeDb, type ItemCheck } from "../engine/dbcheck";
import { loadItemDb, type ItemDb } from "../lib/itemdb";
import { statLabel } from "../lib/stats";
import type { Snapshot } from "../lib/types";

function problem(check: ItemCheck): string[] {
  const out = check.diffs.map(
    (d) => `${statLabel(d.stat)}: game ${d.game}, database ${d.database}`,
  );
  if (check.enchant && !check.enchant.name)
    out.push(
      `Enchant ${check.enchant.id} is not in the database; read from the tooltip instead`,
    );
  for (const d of check.enchant?.diffs ?? []) {
    out.push(
      `Enchant ${check.enchant?.name ?? ""} ${statLabel(d.stat)}: tooltip ${d.game}, database ${d.database}`,
    );
  }
  return out;
}

/** Every imported item and enchant held against the item database. */
export function DatabaseCheck({ snapshot }: { snapshot: Snapshot }) {
  const [db, setDb] = useState<ItemDb | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadItemDb().then(
      (d) => live && setDb(d),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);
  const checks = useMemo(
    () => (db ? crossCheck(snapshot, db.items) : []),
    [db, snapshot],
  );

  if (failed) {
    return (
      <section className="panel">
        <h3>Items against the database</h3>
        <p className="muted">The item database could not be loaded.</p>
      </section>
    );
  }
  if (!db) {
    return (
      <section className="panel">
        <h3>Items against the database</h3>
        <p className="muted">Loading the item database…</p>
      </section>
    );
  }
  if (checks.length === 0) return null;

  const counts = summarizeDb(checks);
  const flagged = checks.filter((c) => problem(c).length > 0);
  const missing = checks.filter((c) => c.status === "missing");
  return (
    <section className="panel">
      <h3>Items against the database</h3>
      <p className="muted small">
        Each piece of gear as the game exported it, held against the WoWSims
        Forever item database. The two are independent sources, so a difference
        means one of them is wrong or out of date. Enchants are looked up in the
        database by the enchant id in the item link.
      </p>
      <p>
        {counts.match} of {checks.length} items match the database exactly
        {counts.differs > 0 ? `, ${counts.differs} ${counts.differs === 1 ? "differs" : "differ"}` : ""}
        {counts.suffix > 0
          ? `, ${counts.suffix} have a random enchantment the database cannot state`
          : ""}
        {counts.missing > 0
          ? `, ${counts.missing} are not in the database`
          : ""}
        . {counts.enchants - counts.enchantsUnknown} of {counts.enchants}{" "}
        enchants were found in the database
        {counts.enchantDiffs > 0
          ? `, ${counts.enchantDiffs} read differently on the tooltip`
          : ""}
        .
      </p>
      {flagged.length > 0 && (
        <table className="plain">
          <thead>
            <tr>
              <th>Item</th>
              <th>Where the sources disagree</th>
            </tr>
          </thead>
          <tbody>
            {flagged.map((c) => (
              <tr key={c.item.uid}>
                <td>
                  <span className="dot warn" /> {c.item.name}
                </td>
                <td className="small">
                  {problem(c).map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {missing.length > 0 && (
        <p className="muted small">
          Not in the database (it lists gear with stats only, so shirts,
          tabards, ammunition and tools are expected here):{" "}
          {missing.map((c) => c.item.name).join(", ")}.
        </p>
      )}
    </section>
  );
}
