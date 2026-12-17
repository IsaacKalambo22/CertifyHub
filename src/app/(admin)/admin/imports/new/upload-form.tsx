"use client";

import { useActionState, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { errorId, FormField } from "@/components/forms/form-field";
import { NativeSelect } from "@/components/forms/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uploadImportAction, type UploadState } from "@/modules/imports/actions/imports";
import type { ImportType } from "@/modules/imports";
import { TYPE_LABELS, TYPE_PARAMS } from "../import-text";

export type ProgrammeOption = { id: string; label: string };

const TYPE_HINTS: Record<ImportType, string> = {
  PARTICIPANTS: "New participants, one per row. Rows that match existing participants are shown for you to decide.",
  ENROLMENTS: "Existing participants, by participant number or email, into one programme.",
};

export function UploadForm({
  types,
  initialType,
  programmes,
  initialProgrammeId,
  moreProgrammes,
  maxBytes,
}: {
  types: ImportType[];
  initialType: ImportType;
  programmes: ProgrammeOption[];
  initialProgrammeId: string;
  moreProgrammes: boolean;
  maxBytes: number;
}) {
  const [state, formAction, pending] = useActionState<UploadState, FormData>(uploadImportAction, {});
  const [type, setType] = useState<ImportType>(initialType);
  const [tooLarge, setTooLarge] = useState(false);
  const fileErrors = tooLarge ? [`The file is larger than ${maxBytes / 1024 / 1024} MB.`] : state.fieldErrors?.file;
  const programmeErrors = state.fieldErrors?.programmeId;

  return (
    <form
      action={formAction}
      className="grid gap-5"
      noValidate
      onSubmit={(event) => {
        // A larger body would be refused before the server could explain why.
        if (tooLarge) event.preventDefault();
      }}
    >
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">What to import</legend>
        {types.map((t) => (
          <label key={t} className="flex items-start gap-3 rounded-lg border p-3 has-checked:border-primary">
            <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="mt-1" />
            <span className="grid gap-0.5">
              <span className="font-medium">{TYPE_LABELS[t]}</span>
              <span className="text-sm text-muted-foreground">{TYPE_HINTS[t]}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {type === "ENROLMENTS" && (
        <FormField
          id="programmeId"
          label="Programme"
          errors={programmeErrors}
          hint={
            programmes.length === 0
              ? "No programme takes enrolments now. Publish one first."
              : moreProgrammes
                ? "Only the first programmes are listed: to import into another, use Import from a file on its enrolment page."
                : "Published and in-progress programmes."
          }
        >
          <NativeSelect
            id="programmeId"
            name="programmeId"
            defaultValue={initialProgrammeId}
            aria-invalid={programmeErrors ? true : undefined}
            aria-describedby={programmeErrors ? errorId("programmeId") : "programmeId-hint"}
          >
            <option value="">Choose a programme</option>
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      <FormField id="file" label="File" errors={fileErrors} hint=".csv or .xlsx">
        <Input
          id="file"
          name="file"
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(event) => setTooLarge((event.target.files?.[0]?.size ?? 0) > maxBytes)}
          aria-invalid={fileErrors ? true : undefined}
          aria-describedby={fileErrors ? errorId("file") : "file-hint"}
        />
      </FormField>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Upload and continue
        </Button>
        <Button asChild variant="outline">
          <a href={`/admin/imports/new/template?type=${TYPE_PARAMS[type]}`} download>
            <Download aria-hidden />
            Download a template
          </a>
        </Button>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      </div>
    </form>
  );
}
