import { useMutation } from "@tanstack/react-query";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  BUDGET_OPTIONS,
  ELEMENT_OPTIONS,
  GENRE_OPTIONS,
  PACE_OPTIONS,
  PLAYER_OPTIONS,
  describeAnswers,
} from "../../../shared/advisorOptions";
import type { ChatMessage, GuidedAnswers, RecommendResponse } from "../../../shared/types";
import { api } from "../api/client";
import { GameCard } from "../components/GameCard";
import { SendIcon } from "../components/Icons";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useAppConfig } from "../hooks/useSession";
import styles from "./AdvisorPage.module.css";

type Mode = "guided" | "chat";

interface Turn {
  id: number;
  role: "assistant" | "user";
  text: string;
  result?: RecommendResponse;
}

const EMPTY_ANSWERS: GuidedAnswers = {
  genres: [],
  elements: [],
  players: "either",
  pace: "any",
  maxPriceDollars: null,
  likedGames: "",
};

const CHAT_EXAMPLES = [
  "A cozy farming game I can play co-op with my partner",
  "Something like Hollow Knight but easier",
  "A story-heavy RPG under $20",
  "Short horror games to play in one evening",
];

/** What the model sees for an earlier answer, so follow-ups like "more like the second one" work. */
function historyText(result: RecommendResponse): string {
  const titles = result.recommendations.map((rec) => rec.game.name);
  return titles.length ? `${result.reply}\n\nRecommended: ${titles.join("; ")}` : result.reply;
}

// ---------------------------------------------------------------------------
// Guided questions
// ---------------------------------------------------------------------------

type StepKey = "genres" | "elements" | "players" | "pace" | "budget" | "liked";

const STEPS: { key: StepKey; question: string }[] = [
  { key: "genres", question: "What kinds of games do you usually enjoy? Pick as many as you like." },
  { key: "elements", question: "Any gameplay you're especially into? Pick up to three, or skip." },
  { key: "players", question: "Do you want to play solo or with other people?" },
  { key: "pace", question: "What pace do you prefer?" },
  { key: "budget", question: "What's your budget?" },
  { key: "liked", question: "Last one: any games you've loved recently? This is optional." },
];

function answerLabel(key: StepKey, answers: GuidedAnswers): string {
  switch (key) {
    case "genres":
      return answers.genres.join(", ") || "No preference";
    case "elements":
      return answers.elements.join(", ") || "No preference";
    case "players":
      return PLAYER_OPTIONS.find((option) => option.value === answers.players)!.label;
    case "pace":
      return PACE_OPTIONS.find((option) => option.value === answers.pace)!.label;
    case "budget":
      return BUDGET_OPTIONS.find((option) => option.value === answers.maxPriceDollars)!.label;
    case "liked":
      return answers.likedGames.trim() || "Skipped";
  }
}

function MultiSelect({
  options,
  selected,
  max,
  onChange,
}: {
  options: readonly string[];
  selected: string[];
  max?: number;
  onChange: (next: string[]) => void;
}) {
  return (
    <div className={styles.choices}>
      {options.map((option) => {
        const isSelected = selected.includes(option);
        const disabled = !isSelected && max !== undefined && selected.length >= max;
        return (
          <button
            key={option}
            type="button"
            className={styles.choice}
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onChange(isSelected ? selected.filter((item) => item !== option) : [...selected, option])}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

function SingleSelect<T>({
  options,
  value,
  onPick,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onPick: (value: T) => void;
}) {
  return (
    <div className={styles.choices}>
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          className={styles.choice}
          aria-pressed={option.value === value}
          onClick={() => onPick(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function GuidedFlow({ onComplete }: { onComplete: (answers: GuidedAnswers) => void }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<GuidedAnswers>(EMPTY_ANSWERS);
  const current = STEPS[step]!;
  const next = () => (step === STEPS.length - 1 ? onComplete(answers) : setStep(step + 1));
  const pick = <K extends keyof GuidedAnswers>(key: K, value: GuidedAnswers[K]) => {
    setAnswers({ ...answers, [key]: value });
    if (step < STEPS.length - 1) setStep(step + 1);
  };

  return (
    <>
      {STEPS.slice(0, step).map((done, index) => (
        <div key={done.key}>
          <div className={`${styles.bubble} ${styles.assistant}`}>{done.question}</div>
          <div className={`${styles.bubble} ${styles.user}`}>
            {answerLabel(done.key, answers)}
            <button type="button" className={styles.edit} onClick={() => setStep(index)}>
              Change
            </button>
          </div>
        </div>
      ))}

      <div className={`${styles.bubble} ${styles.assistant}`}>{current.question}</div>
      <div className={styles.stepControls}>
        {current.key === "genres" && (
          <MultiSelect
            options={GENRE_OPTIONS}
            selected={answers.genres}
            onChange={(genres) => setAnswers({ ...answers, genres })}
          />
        )}
        {current.key === "elements" && (
          <MultiSelect
            options={ELEMENT_OPTIONS}
            selected={answers.elements}
            max={3}
            onChange={(elements) => setAnswers({ ...answers, elements })}
          />
        )}
        {current.key === "players" && (
          <SingleSelect options={PLAYER_OPTIONS} value={answers.players} onPick={(value) => pick("players", value)} />
        )}
        {current.key === "pace" && (
          <SingleSelect options={PACE_OPTIONS} value={answers.pace} onPick={(value) => pick("pace", value)} />
        )}
        {current.key === "budget" && (
          <SingleSelect
            options={BUDGET_OPTIONS}
            value={answers.maxPriceDollars}
            onPick={(value) => pick("maxPriceDollars", value)}
          />
        )}
        {current.key === "liked" && (
          <input
            className="input"
            placeholder="e.g. Hades, Stardew Valley, The Witcher 3"
            value={answers.likedGames}
            maxLength={300}
            onChange={(event) => setAnswers({ ...answers, likedGames: event.target.value })}
            onKeyDown={(event) => event.key === "Enter" && next()}
            autoFocus
          />
        )}
        <div className={styles.stepActions}>
          {step > 0 && (
            <button type="button" className="button button-ghost" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button type="button" className="button button-primary" onClick={next}>
            {step === STEPS.length - 1
              ? "Find games"
              : current.key === "genres" && answers.genres.length === 0
                ? "Skip"
                : "Next"}
          </button>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function ResultTurn({ result }: { result: RecommendResponse }) {
  return (
    <div className={styles.result}>
      <div className={`${styles.bubble} ${styles.assistant}`}>{result.reply}</div>
      {result.recommendations.length > 0 && (
        <div className={`grid ${styles.picks}`}>
          {result.recommendations.map((rec) => (
            <GameCard key={rec.game.appid} game={rec.game} note={rec.reason} />
          ))}
        </div>
      )}
    </div>
  );
}

export function AdvisorPage() {
  useDocumentTitle("Game advisor");
  const config = useAppConfig();
  const [mode, setMode] = useState<Mode>("guided");
  const [guidedDone, setGuidedDone] = useState(false);
  const [guidedKey, setGuidedKey] = useState(0);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const nextId = useRef(1);
  const bottomRef = useRef<HTMLDivElement>(null);

  const addTurn = (turn: Omit<Turn, "id">) => setTurns((current) => [...current, { ...turn, id: nextId.current++ }]);

  const ask = useMutation({
    mutationFn: (input: { kind: "guided"; answers: GuidedAnswers } | { kind: "chat"; messages: ChatMessage[] }) =>
      input.kind === "guided" ? api.advisorGuided(input.answers) : api.advisorChat(input.messages),
    onSuccess: (result) => {
      addTurn({ role: "assistant", text: result.reply, result });
      setHistory((current) => [...current, { role: "assistant", content: historyText(result) }]);
    },
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, ask.isPending]);

  const reset = (nextMode: Mode) => {
    setMode(nextMode);
    setTurns([]);
    setHistory([]);
    setGuidedDone(false);
    setGuidedKey((key) => key + 1);
    ask.reset();
  };

  const completeGuided = (answers: GuidedAnswers) => {
    const summary = describeAnswers(answers) || "Surprise me with something good.";
    setGuidedDone(true);
    addTurn({ role: "user", text: summary });
    setHistory([{ role: "user", content: `Recommend some games for me.\n\n${summary}` }]);
    ask.mutate({ kind: "guided", answers });
  };

  const send = (text: string) => {
    const content = text.trim();
    if (!content || ask.isPending) return;
    // Keep the request within the server's 20-message limit by dropping the oldest exchange.
    const messages = [...history, { role: "user" as const, content }].slice(-19);
    while (messages[0]?.role !== "user") messages.shift();
    addTurn({ role: "user", text: content });
    setHistory(messages);
    setDraft("");
    ask.mutate({ kind: "chat", messages });
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    send(draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send(draft);
    }
  };

  const showComposer = mode === "chat" || guidedDone;

  return (
    <div className={`container ${styles.page}`}>
      <header className={styles.header}>
        <div>
          <h1>Game advisor</h1>
          <p className="secondary">
            {config?.aiEnabled
              ? "Tell it what you like and it will suggest Steam games, then refine the picks with follow-up questions."
              : "Pick what you like and it will find matching, well-reviewed Steam games."}
          </p>
        </div>
        <div className="segmented" role="group" aria-label="Advisor mode">
          <button type="button" aria-pressed={mode === "guided"} onClick={() => reset("guided")}>
            Guided
          </button>
          <button type="button" aria-pressed={mode === "chat"} onClick={() => reset("chat")}>
            Describe it
          </button>
        </div>
      </header>

      {config && !config.aiEnabled && (
        <p className={styles.notice}>
          AI is off on this server, so picks come from matching Steam tags. Add an Anthropic API key to get
          conversational recommendations.
        </p>
      )}

      <div className={styles.conversation} aria-live="polite">
        {mode === "guided" && !guidedDone && <GuidedFlow key={guidedKey} onComplete={completeGuided} />}

        {mode === "chat" && turns.length === 0 && (
          <div className={styles.examples}>
            <div className={`${styles.bubble} ${styles.assistant}`}>
              Describe the kind of game you're in the mood for. Mention genres, games you liked, who you're playing
              with, or a budget.
            </div>
            <div className={styles.choices}>
              {CHAT_EXAMPLES.map((example) => (
                <button key={example} type="button" className={styles.choice} onClick={() => send(example)}>
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn) =>
          turn.role === "user" ? (
            <div key={turn.id} className={`${styles.bubble} ${styles.user}`}>
              {turn.text}
            </div>
          ) : (
            <ResultTurn key={turn.id} result={turn.result!} />
          ),
        )}

        {ask.isPending && (
          <div className={`${styles.bubble} ${styles.assistant} ${styles.thinking}`}>
            <span className="spinner" /> Looking for games…
          </div>
        )}
        {ask.error && (
          <div className={`${styles.bubble} ${styles.assistant} ${styles.failed}`}>
            <span className="form-error">{ask.error.message}</span>
            {ask.variables && (
              <button type="button" className="button button-small" onClick={() => ask.mutate(ask.variables!)}>
                Retry
              </button>
            )}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {showComposer && (
        <form className={styles.composer} onSubmit={onSubmit}>
          <textarea
            className="input"
            rows={1}
            placeholder={
              turns.length
                ? "Ask a follow-up, e.g. “cheaper ones” or “more like the first one”"
                : "Describe a game you'd enjoy…"
            }
            value={draft}
            maxLength={2000}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Message the advisor"
          />
          <button
            type="submit"
            className="button button-primary"
            disabled={!draft.trim() || ask.isPending}
            aria-label="Send"
          >
            <SendIcon size={16} />
          </button>
          {mode === "guided" && (
            <button type="button" className="button button-ghost" onClick={() => reset("guided")}>
              Start over
            </button>
          )}
        </form>
      )}
    </div>
  );
}
