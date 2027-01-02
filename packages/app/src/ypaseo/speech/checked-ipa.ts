// YPaseo fork: see YPASEO.md. The chat's host may have a program that corrects the pronunciations a
// model wrote and fills in those it left out (packages/server/src/ypaseo/ipa-check.ts). Until it
// answers, or when it does not, the card shows what the model wrote.
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { MarkdownStreamingContext } from "@/components/markdown/streaming-context";
import { useHostQuery } from "@/data/host-query";
import { useHostFeature } from "@/runtime/host-features";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { withIpa, type Gloss } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { answerKey, gapsIn, questionOf } from "./missing-ipa";

/** A card of a reply still being written is finished once it stays the same for this long. */
const SETTLED_MS = 400;
/** A program registered or removed meanwhile is noticed after this, by the next card. */
const KNOWN_FOR_MS = 60_000;

function useIsSettled(gloss: Gloss): boolean {
  const streaming = useContext(MarkdownStreamingContext);
  const [settled, setSettled] = useState<Gloss | null>(null);
  useEffect(() => {
    if (!streaming) return;
    const timer = setTimeout(() => setSettled(gloss), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [gloss, streaming]);
  return !streaming || settled === gloss;
}

/** During its turn, the agent may teach the program a word that a card lacks. */
function useAfterTurn(isWaiting: boolean, askAgain: () => unknown) {
  const { serverId = "", agentId = "" } = useAssistantFileLinkEnvironment();
  const isRunning = useSessionStore(
    ({ sessions }) => sessions[serverId]?.agents?.get(agentId)?.status === "running",
  );
  const wasRunning = useRef(isRunning);
  useEffect(() => {
    if (wasRunning.current && !isRunning && isWaiting) void askAgain();
    wasRunning.current = isRunning;
  }, [isRunning, isWaiting, askAgain]);
}

/** The card as the host's program has it, and whether its pronunciation is still to come. */
export function useCheckedIpa(
  gloss: Gloss,
  language: string,
): { gloss: Gloss; isIpaComing: boolean } {
  const serverId = useAssistantFileLinkEnvironment().serverId ?? "";
  const client = useHostRuntimeClient(serverId);
  const connected = useHostRuntimeIsConnected(serverId);
  const supported = useHostFeature(serverId, "ipaCheck");
  const canAsk = supported && connected && client !== null && gloss.sentence !== "";
  // Asked with no words, the host only says whether it has a program for the language.
  const { data: known } = useHostQuery({
    serverId,
    queryKey: ["ypaseo", "ipa-language", serverId, language],
    read: async (client) => (await client.checkIpa({ language, words: [], ipa: [] })).ipa !== null,
    enabled: canAsk,
    dataShape: "value",
    staleTimeMs: KNOWN_FOR_MS,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const settled = useIsSettled(gloss);
  const question = useMemo(() => questionOf(gloss, language), [gloss, language]);
  const { data, isError, refetch } = useHostQuery({
    serverId,
    queryKey: answerKey(serverId, question),
    read: (client) => client.checkIpa(question),
    enabled: canAsk && known === true && settled,
    dataShape: "value",
    // One that lacks a word is asked about again when it comes back into view.
    immutableWhen: (answer) => answer.ipa !== null && gapsIn(gloss, answer).length === 0,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const lacksWord = useMemo(
    () => data !== undefined && gapsIn(gloss, data).length > 0,
    [data, gloss],
  );
  useAfterTurn(canAsk && lacksWord, refetch);
  const checked = useMemo(
    () => (data?.ipa ? withIpa(gloss, data.ipa, data.pieces) : gloss),
    [data, gloss],
  );
  return {
    gloss: checked,
    isIpaComing: canAsk && known === true && data === undefined && !isError,
  };
}
