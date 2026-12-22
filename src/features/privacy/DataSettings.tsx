import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { RETENTION_CHOICES } from "../../../contracts";
import { apiResponse } from "../../shared/lib/api";
import { forgetDevice } from "../../shared/lib/device-data";
import { PrivacyNotice } from "../../shared/ui/PrivacyNotice";
import { appConfigQueryOptions, meQueryOptions, useAuth } from "../auth";

/** The Account screen's "Your data" section: how long things are kept, a copy of everything, and deleting the account. */
export function DataSettings() {
  const { tenant, role } = useAuth();
  const queryClient = useQueryClient();
  const contact = useQuery(appConfigQueryOptions).data?.privacyContact ?? null;

  const retention = useMutation({
    mutationFn: (retentionDays: number) => apiResponse("/settings", { method: "PUT", body: JSON.stringify({ retentionDays }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: meQueryOptions.queryKey }),
  });

  // Fetched and handed over as a file, because an installed app has no "save link as".
  const download = useMutation({
    mutationFn: async () => {
      const url = URL.createObjectURL(await (await apiResponse("/me/export")).blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "ar-assistant-my-data.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });

  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const remove = useMutation({
    mutationFn: () => apiResponse("/me", { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) }),
    onSuccess: async () => {
      queryClient.clear();
      await forgetDevice();
      window.location.assign("/");
    },
  });

  return (
    <section className="panel section">
      <h2>Your data</h2>

      <label className="stack-label" htmlFor="retention-days">
        Delete each session automatically after
      </label>
      <select
        id="retention-days"
        // The choice just made shows while it is being saved, instead of snapping back to the old one.
        value={retention.isPending ? retention.variables : tenant.retentionDays}
        disabled={role !== "owner" || retention.isPending}
        onChange={(e) => retention.mutate(Number(e.target.value))}
      >
        {RETENTION_CHOICES.map((days) => (
          <option key={days} value={days}>
            {days} days
          </option>
        ))}
      </select>
      <p className="note">Applies to sessions you start from now on. Ones you already have keep their date.</p>
      {retention.isError && (
        <p className="message" role="alert">
          Could not save that. Check your connection and try again.
        </p>
      )}

      <button type="button" className="button secondary" disabled={download.isPending} onClick={() => download.mutate()}>
        {download.isPending ? "Preparing…" : "Download my data"}
      </button>
      {download.isError && (
        <p className="message" role="alert">
          Could not prepare the file. Check your connection and try again.
        </p>
      )}

      {!confirming ? (
        <button type="button" className="button secondary" onClick={() => setConfirming(true)}>
          Delete my account…
        </button>
      ) : (
        <form
          className="stack-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === "DELETE") remove.mutate();
          }}
        >
          <p className="message" role="alert">
            This deletes your account, every session, their conversations and steps, and your passkeys, now. It
            cannot be undone. Download your data first if you want a copy.
          </p>
          <label htmlFor="confirm-delete">Type DELETE to confirm</label>
          <input id="confirm-delete" type="text" autoComplete="off" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {remove.isError && (
            <p className="message" role="alert">
              Could not delete the account. Check your connection and try again.
            </p>
          )}
          <div className="call-controls">
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setConfirming(false);
                setTyped("");
              }}
            >
              Cancel
            </button>
            <button type="submit" className="button danger" disabled={typed !== "DELETE" || remove.isPending}>
              Delete everything
            </button>
          </div>
        </form>
      )}

      <PrivacyNotice contact={contact} retentionDays={tenant.retentionDays} />
    </section>
  );
}
