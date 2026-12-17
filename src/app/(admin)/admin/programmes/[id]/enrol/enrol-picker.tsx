"use client";

import { useActionState, useId, useState, useTransition } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2, Search, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_BULK_ENROLMENT } from "@/modules/enrolments";
import {
  enrolParticipantsAction,
  findCandidatesAction,
  type Candidate,
  type CandidateSearch,
  type EnrolState,
} from "@/modules/enrolments/actions/enrolments";

type Chosen = Pick<Candidate, "id" | "participantNumber" | "name">;

/**
 * Search, tick, enrol. The ticked participants stay chosen across searches.
 * Searching is a Server Action (POST), so names never reach the URL.
 */
export function EnrolPicker({ programmeId, placesLeft }: { programmeId: string; placesLeft: number | null }) {
  const uid = useId();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<CandidateSearch & { for?: string }>({});
  const [searching, startSearch] = useTransition();
  const [chosen, setChosen] = useState<Map<string, Chosen>>(new Map());
  const [state, enrol, enrolling] = useActionState<EnrolState, FormData>(async (prev, formData) => {
    const next = await enrolParticipantsAction(prev, formData);
    if (next.enrolled?.length) {
      setChosen(new Map());
      setSearch({});
    }
    return next;
  }, {});

  const runSearch = () =>
    startSearch(async () => {
      const term = query.trim();
      setSearch({ ...(await findCandidatesAction(programmeId, term)), for: term });
    });

  const toggle = (c: Candidate) =>
    setChosen((current) => {
      const next = new Map(current);
      if (next.has(c.id)) next.delete(c.id);
      else if (next.size < MAX_BULK_ENROLMENT) next.set(c.id, { id: c.id, participantNumber: c.participantNumber, name: c.name });
      return next;
    });

  const overCapacity = placesLeft !== null && chosen.size > placesLeft;
  const full = placesLeft === 0;

  return (
    <div className="grid gap-6">
      {state.ok && (
        <Alert role="status">
          <CheckCircle2 aria-hidden />
          <AlertDescription>
            {state.ok} {state.enrolled?.map((e) => `${e.participantNumber} → ${e.enrolmentNumber}`).join(", ")}
          </AlertDescription>
        </Alert>
      )}
      {state.error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden />
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      {state.skipped && state.skipped.length > 0 && (
        <div role="status" className="rounded-lg border p-3 text-sm">
          <p className="font-medium">Not enrolled:</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {state.skipped.map((s, i) => (
              <li key={i}>{s.participantNumber ?? "Unknown participant"}: {s.reason}</li>
            ))}
          </ul>
        </div>
      )}

      {full && <p className="text-sm text-muted-foreground">The programme is full. Raise its capacity to enrol more.</p>}

      <div
        hidden={full}
        role="search"
        aria-label="Participant search"
        className="flex flex-wrap items-end gap-3"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            runSearch();
          }
        }}
      >
        <div className="grid flex-1 gap-1">
          <label htmlFor={`${uid}-q`} className="text-sm font-medium">Find participants</label>
          <Input id={`${uid}-q`} type="search" maxLength={100} autoComplete="off" placeholder="Name, email or number" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button type="button" variant="outline" onClick={runSearch} disabled={searching || query.trim().length < 2}>
          {searching ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />}
          Search
        </Button>
      </div>

      <div aria-live="polite" className="grid gap-2">
        {search.error && <p className="text-sm text-destructive">{search.error}</p>}
        {search.candidates && search.candidates.length === 0 && <p className="text-sm text-muted-foreground">No active participants match.</p>}
        {search.candidates && search.candidates.length > 0 && (
          <fieldset className="grid gap-1">
            <legend className="sr-only">Search results</legend>
            <ul className="divide-y rounded-lg border text-sm">
              {search.candidates.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                  <input
                    id={`${uid}-${c.id}`}
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={chosen.has(c.id)}
                    disabled={c.enrolled}
                    onChange={() => toggle(c)}
                  />
                  <label htmlFor={`${uid}-${c.id}`} className="flex flex-1 flex-wrap justify-between gap-2">
                    <span className="wrap-anywhere">
                      <span className="font-medium">{c.name}</span> <span className="text-muted-foreground tabular-nums">{c.participantNumber}</span>
                      {c.email && <span className="block text-muted-foreground">{c.email}</span>}
                    </span>
                    {c.enrolled && <span className="text-muted-foreground">Already enrolled</span>}
                  </label>
                </li>
              ))}
            </ul>
            {search.more && <p className="text-xs text-muted-foreground">More participants match. Search more precisely to see them.</p>}
          </fieldset>
        )}
      </div>

      <form action={enrol} hidden={full} className="grid gap-3 border-t pt-4">
        <input type="hidden" name="programmeId" value={programmeId} />
        <h2 className="text-sm font-semibold">Chosen: {chosen.size}</h2>
        {chosen.size > 0 && (
          <ul className="flex flex-wrap gap-2 text-sm">
            {[...chosen.values()].map((c) => (
              <li key={c.id} className="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-3">
                <input type="hidden" name="participantId" value={c.id} />
                {c.name} <span className="text-muted-foreground tabular-nums">{c.participantNumber}</span>
                <button
                  type="button"
                  className="rounded-full p-1 hover:bg-muted"
                  aria-label={`Remove ${c.name}`}
                  onClick={() => setChosen((m) => { const n = new Map(m); n.delete(c.id); return n; })}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {overCapacity && (
          <p className="text-sm text-destructive">
            Only {placesLeft} place{placesLeft === 1 ? "" : "s"} left: the first {placesLeft} chosen will be enrolled and the rest skipped.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={enrolling || chosen.size === 0}>
            {enrolling && <Loader2 className="animate-spin" aria-hidden />}
            Enrol {chosen.size || ""} participant{chosen.size === 1 ? "" : "s"}
          </Button>
        </div>
      </form>
      <div>
        <Button asChild variant="outline"><Link href={`/admin/programmes/${programmeId}/enrolments`}>View enrolments</Link></Button>
      </div>
    </div>
  );
}
