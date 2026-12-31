// YPaseo fork: see YPASEO.md (workspace starters). What choosing a starter's item does to the New
// workspace form: its agent settings go into the form, and its prompt is sent at once unless
// something is typed already. A draft is never replaced, and leaving the starter brings the
// form's own settings back.
import { useEffect, useRef, useState } from "react";
import type { LaunchTarget } from "@/create-agent-preferences/preferences";
import type { useAgentInputDraft } from "@/composer/draft/input-draft";
import type { MessagePayload } from "@/composer/types";
import { withStarterAgent, type AgentForm, type StarterChoice } from "./starters";

/** How long a host may take to say which models it has. */
const MODELS_TIMEOUT_MS = 15_000;

type Draft = ReturnType<typeof useAgentInputDraft>;

interface StarterLaunchInput {
  choice: StarterChoice | null;
  draft: Draft;
  launchTarget: LaunchTarget | null;
  setLaunchTarget: (target: LaunchTarget | null) => void;
  /** Locks the form while a prompt waits to be sent. */
  setPending: (action: "chat" | null) => void;
  setError: (message: string | null) => void;
  submit: (payload: MessagePayload) => Promise<void>;
}

/** The form as it was before the first starter, and what the last one made of it. */
interface Visit {
  form: AgentForm;
  launchTarget: LaunchTarget | null;
  applied: AgentForm | null;
  /** The prompt a starter put in the composer. It is not a draft of the user's. */
  prompt: string | null;
}

function formOf({ composerState }: Draft): AgentForm {
  return {
    provider: composerState?.selectedProvider ?? "",
    modelId: composerState?.selectedModel ?? "",
    modeId: composerState?.selectedMode ?? "",
    thinkingOptionId: composerState?.selectedThinkingOptionId ?? "",
    systemPrompt: composerState?.selectedSystemPrompt ?? "",
    compaction: composerState?.selectedCompaction,
  };
}

function sameForm(a: AgentForm | null, b: AgentForm): boolean {
  return a !== null && JSON.stringify(a) === JSON.stringify(b);
}

export function useStarterLaunch(input: StarterLaunchInput): void {
  const { choice, draft } = input;
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });
  const visit = useRef<Visit | null>(null);
  // The choice whose settings are still to be put into the form, then the one whose are in it.
  const [waiting, setWaiting] = useState<StarterChoice | null>(null);
  const [applied, setApplied] = useState<StarterChoice | null>(null);
  const sends = useRef<StarterChoice | null>(null);
  // What the starter leaves open comes from the form, so the form must have its own settings first.
  const { composerState, isHydrated } = draft;
  const hasForm =
    Boolean(composerState?.selectedProvider) || composerState?.isAllModelsLoading === false;
  const isReady = isHydrated && hasForm;

  useEffect(() => {
    if (!isReady) return;
    const { draft: current, launchTarget, setLaunchTarget, setPending, setError } = latest.current;
    const typed = current.textSource.getSnapshot();
    const isOwnText = typed.trim() !== "" && typed !== visit.current?.prompt;
    if (!choice) {
      const left = visit.current;
      if (!left) return;
      visit.current = null;
      setWaiting(null);
      if (sameForm(left.applied, formOf(current))) {
        current.composerState?.applyProfileOnce({ ...left.form, options: {} });
      }
      if (left.prompt !== null && !isOwnText) current.replaceText("");
      setLaunchTarget(left.launchTarget);
      return;
    }
    visit.current ??= { form: formOf(current), launchTarget, applied: null, prompt: null };
    const prompt = choice.item.prompt ?? "";
    const isDraft = isOwnText || current.attachments.length > 0;
    if (!isDraft && typed !== prompt) current.replaceText(prompt);
    if (!isOwnText) visit.current.prompt = prompt;
    const isSent = prompt !== "" && !isDraft;
    sends.current = isSent ? choice : null;
    setLaunchTarget({ kind: "chat" });
    setError(null);
    if (isSent) setPending("chat");
    setWaiting(choice);
  }, [choice, isReady]);

  // The provider's models arrive in their own time, and again for another folder.
  useEffect(() => {
    if (!waiting || !composerState || !visit.current) return;
    const { form } = visit.current;
    const wanted = withStarterAgent(form, waiting.item.agent);
    if (!composerState.applyProfileOnce({ ...wanted, options: {} })) return;
    setWaiting(null);
    setApplied(waiting);
  }, [composerState, waiting]);

  // By this render the form has the settings.
  useEffect(() => {
    if (!applied) return;
    const { draft: current, setPending, submit } = latest.current;
    setApplied(null);
    if (visit.current) visit.current.applied = formOf(current);
    if (sends.current !== applied) return;
    sends.current = null;
    // Sending locks the form itself, and lets go of it when that fails.
    setPending(null);
    const { cwd, prompt = "" } = applied.item;
    void submit({ text: prompt, attachments: [], cwd });
  }, [applied]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      const { draft: current, setPending, setError } = latest.current;
      const provider = waiting.item.agent.provider ?? formOf(current).provider;
      setWaiting(null);
      if (sends.current === waiting) setPending(null);
      sends.current = null;
      setError(
        `${provider || "The agent"} is not ready on this host, so its settings are not set.`,
      );
    }, MODELS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
}
