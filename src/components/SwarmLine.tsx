import { useEffect, useMemo, useState } from 'react';
import { money } from '../lib/format';
import { isStill } from '../lib/media';

/** How many of the lines always open, in this order. The rest are shuffled. */
const FIRST: number = 3;

/** The design's lines. `{m}` is how many agents work now, `{c}` what the last two weeks cost. */
const LINES: string[] = [
  'Do the git thing. I don’t know what it is, but just do that.',
  'Let Claude cook.',
  'It’s so over. Wait, it passed. We’re so back.',
  'Swarm it. Swarm it hard. We’ll take care of the budget.',
  'You can do better, Claude. Lock it in.',
  'Don’t use your brain, use AI.',
  'You’re an expert, okay, you worked at NASA, I don’t care.',
  'My job is to write the slop prompts.',
  'I feel like we’re a hundred years into the future.',
  'It is absolute cinema.',
  'It’s like becoming like a god, chat.',
  'When I say swarm, we’re going cook mode. Understood?',
  'I still don’t know what git is, but git worked.',
  'I want everything swarmed.',
  'I want to see the cubicles.',
  'Chat, is this real? It passed on the first try.',
  'Chat, who approved this? It was me. I approved this.',
  'That was staging, chat. Don’t clip that.',
  'We’re not behind, chat. The calendar is ahead.',
  'Chat, we’re hyperswarmed. One of these guys built Settings. Nobody knows which.',
  'Plan guy has a plan. Build guy has not read it.',
  'Review guy said no. Build guy took it personally.',
  'He said done. Which done? There are like four dones.',
  'We don’t have tech debt. We have tech lore.',
  'The branch has a name, chat. It’s Kevin.',
  'Works on his machine. He IS the machine.',
  'Merge conflict. Two guys, one line, zero chill.',
  'You slept eight hours? The agents are concerned.',
  'The budget is fine. Don’t look at the chart. It’s fine.',
  'Tests are green. Nobody move. Nobody touch anything.',
  'The plan was five steps. We’re on step nine. Trust.',
  'He reverted the revert. That’s called progress.',
  '{m} guys working, zero guys talking. Dream team.',
  '{c} for all this? That’s like two sandwiches.',
  'Everything’s on fire. The good kind.',
  'Press N on the board for a new ticket.',
  'Press / on the board to search.',
  // NOTE: "Hover" in the design; here a click opens it.
  'Click the stream to see who’s in there.',
  'Select words in a plan to comment on them.',
  'Dark mode is in the corner, bottom left. Save your eyes, chat.',
  'Connect Claude in Settings, then make tickets without opening Forge.',
  'One artifact can go on many tickets.',
];

const EACH_MS: number = 9_000;

const WORDS: string[] = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const inWords = (count: number): string => WORDS[count - 2] ?? String(count);

function deckOf(): string[] {
  const rest = LINES.slice(FIRST).map((line) => ({ line, at: Math.random() }));
  const shuffled: string[] = rest.toSorted((a, b) => a.at - b.at).map(({ line }) => line);

  return [...LINES.slice(0, FIRST), ...shuffled];
}

/**
 * The design's lines, one after the other. A click shows the next, and a pointer or the focus on
 * it holds it. With reduced motion only a click does. A line about a number needs that number.
 */
export function SwarmLine({ working = 0, spent = 0 }: { working?: number; spent?: number }) {
  const [deck] = useState(deckOf);
  const [at, setAt] = useState(0);
  const [isHeld, setIsHeld] = useState(false);
  const lines: string[] = useMemo(
    () =>
      deck
        .filter((l) => (working > 1 || !l.includes('{m}')) && (spent > 0 || !l.includes('{c}')))
        .map((l) => l.replace('{m}', inWords(working)).replace('{c}', money(spent))),
    [deck, working, spent],
  );

  useEffect(() => {
    if (isHeld || isStill()) return;
    const timer = setTimeout(() => setAt(at + 1), EACH_MS);

    return () => clearTimeout(timer);
  }, [at, isHeld]);

  return (
    <button
      type="button"
      title="Another one"
      className="max-w-full cursor-pointer text-left text-balance"
      onClick={() => setAt(at + 1)}
      onPointerEnter={() => setIsHeld(true)}
      onPointerLeave={() => setIsHeld(false)}
      onFocus={() => setIsHeld(true)}
      onBlur={() => setIsHeld(false)}
    >
      <span key={at} className="animate-pop inline-block">
        {lines[at % lines.length]}
      </span>
    </button>
  );
}
