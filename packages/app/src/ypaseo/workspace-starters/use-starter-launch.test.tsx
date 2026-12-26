// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StarterChoice } from "./starters";
import { useStarterLaunch } from "./use-starter-launch";

type Input = Parameters<typeof useStarterLaunch>[0];

const FORM = {
  selectedProvider: "claude",
  selectedModel: "own",
  selectedMode: "default",
  selectedThinkingOptionId: "high",
  selectedSystemPrompt: "",
};

const choose = (title: string, prompt?: string): StarterChoice => ({
  serverId: "host",
  starter: { id: "recipes", title: "Recipes" },
  item: { title, cwd: `/${title}`, prompt, agent: { provider: "codex", model: "fast" } },
});

/** The screen: a composer, a form, and models that may still be on their way. */
function screen() {
  const state = {
    text: "",
    form: { ...FORM },
    loaded: true,
    hydrated: true,
    attachments: [] as unknown[],
    submit: vi.fn(async () => {}),
    setPending: vi.fn(),
    setError: vi.fn(),
    setLaunchTarget: vi.fn(),
  };
  const view = renderHook(
    ({ choice }: { choice: StarterChoice | null }) => {
      const composerState = {
        ...state.form,
        isAllModelsLoading: !state.loaded,
        applyProfileOnce: (profile: Record<string, string>) => {
          if (!state.loaded) return false;
          state.form = {
            selectedProvider: profile.provider!,
            selectedModel: profile.modelId!,
            selectedMode: profile.modeId!,
            selectedThinkingOptionId: profile.thinkingOptionId!,
            selectedSystemPrompt: profile.systemPrompt!,
          };
          return true;
        },
      };
      const draft = {
        composerState,
        isHydrated: state.hydrated,
        attachments: state.attachments,
        textSource: { getSnapshot: () => state.text },
        replaceText: (text: string) => (state.text = text),
      };
      useStarterLaunch({ ...state, choice, draft, launchTarget: null } as unknown as Input);
    },
    { initialProps: { choice: null as StarterChoice | null } },
  );
  let last: StarterChoice | null = null;
  const show = (choice: StarterChoice | null = last) => {
    last = choice;
    view.rerender({ choice });
  };
  return { state, show };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("useStarterLaunch", () => {
  it("sends the item's prompt at once, with its settings in the form", () => {
    const { state, show } = screen();
    show(choose("bread", "Bake"));
    expect(state.form).toMatchObject({ selectedProvider: "codex", selectedModel: "fast" });
    expect(state.submit).toHaveBeenCalledTimes(1);
    expect(state.submit).toHaveBeenCalledWith({ text: "Bake", attachments: [], cwd: "/bread" });
    expect(state.setLaunchTarget).toHaveBeenLastCalledWith({ kind: "chat" });
  });

  it("keeps what is typed and sends nothing", () => {
    const { state, show } = screen();
    state.text = "My own words";
    show(choose("bread", "Bake"));
    expect(state.text).toBe("My own words");
    expect(state.form.selectedProvider).toBe("codex");
    expect(state.submit).not.toHaveBeenCalled();
  });

  it("counts an attachment as something typed", () => {
    const { state, show } = screen();
    state.attachments = [{}];
    show(choose("bread", "Bake"));
    expect(state.text).toBe("");
    expect(state.submit).not.toHaveBeenCalled();
  });

  it("only sets the form when the item has no prompt", () => {
    const { state, show } = screen();
    show(choose("bread"));
    expect(state.form.selectedModel).toBe("fast");
    expect(state.submit).not.toHaveBeenCalled();
    expect(state.setPending).not.toHaveBeenCalled();
  });

  it("waits for the draft and for the models", () => {
    const { state, show } = screen();
    state.hydrated = false;
    show(choose("bread", "Bake"));
    expect(state.text).toBe("");
    state.hydrated = true;
    state.loaded = false;
    show();
    expect(state.text).toBe("Bake");
    expect(state.setPending).toHaveBeenLastCalledWith("chat");
    expect(state.submit).not.toHaveBeenCalled();
    state.loaded = true;
    show();
    expect(state.submit).toHaveBeenCalledTimes(1);
  });

  it("lets go of the form when the models never come, and replaces its own prompt next time", () => {
    const { state, show } = screen();
    state.loaded = false;
    show(choose("bread", "Bake"));
    act(() => void vi.advanceTimersByTime(15_000));
    expect(state.setPending).toHaveBeenLastCalledWith(null);
    expect(state.setError).toHaveBeenLastCalledWith(expect.stringContaining("codex is not ready"));
    expect(state.submit).not.toHaveBeenCalled();
    state.loaded = true;
    show(choose("soup", "Cook"));
    expect(state.submit).toHaveBeenCalledWith(expect.objectContaining({ text: "Cook" }));
  });

  it("brings the form's own settings back unless they were changed since", () => {
    const { state, show } = screen();
    show(choose("bread"));
    show(null);
    expect(state.form).toEqual(FORM);

    show(choose("bread"));
    state.form = { ...state.form, selectedModel: "picked" };
    show(null);
    expect(state.form.selectedModel).toBe("picked");
  });
});
