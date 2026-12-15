import { useState } from "react";
import { WarningCircle } from "@phosphor-icons/react/dist/csr/WarningCircle";
import "./request-recovery.css";

/** Recovery only stages text or opens settings; it never resubmits an attempt. */
export function RequestRecovery({ details, prompt, hasAttachments, onDraft, onReviewModel }: {
  details: string;
  prompt?: string;
  hasAttachments?: boolean;
  onDraft?: (text: string) => void;
  onReviewModel?: () => void;
}) {
  const [staged, setStaged] = useState(false);
  const modelChanged = /queued provider\/model|model.*saved selection/i.test(details);
  return <section className="request-recovery" aria-label="Request recovery">
    <WarningCircle size={22} aria-hidden="true" />
    <div>
      <h3>{modelChanged ? "This request needs a quick check" : "This request couldn’t finish"}</h3>
      <p>{modelChanged
        ? "This request’s model doesn’t match the agent’s current selection. Review the model before sending again."
        : "Review the details below before trying again. You can bring the request back into your draft."}</p>
      <div className="request-recovery__actions">
        {modelChanged && onReviewModel ? <button type="button" className="button button-primary" onClick={onReviewModel}>Review model</button> : null}
        {prompt && onDraft ? <button type="button" className="button button-secondary" disabled={staged} onClick={() => { onDraft(prompt); setStaged(true); }}>{staged ? "Added to draft" : "Edit request"}</button> : null}
      </div>
      {staged ? <p role="status">Request added to your draft. {hasAttachments ? "Add any files again, then review before sending." : "Review it before sending."}</p> : null}
      <details><summary>Technical details</summary><p>{details}</p></details>
    </div>
  </section>;
}
