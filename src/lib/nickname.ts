import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { isInvalidRequest } from '../api';
import { useUpdateMe } from '../api/queries';
import type { Me } from '../api/types';
import { MAX_NICKNAME, nameOf } from './people';

const REFUSED: string = 'Forge can’t use this one. Leave out @ and hidden characters.';
/** How long "Saved" shows. */
const SAID_MS: number = 1800;

/**
 * The signed-in person's name in a field that saves when it is left, or on Enter; Escape takes it
 * back. An empty name, or their Google one, means their Google name.
 */
export function useNickname(me: Me, onRefused?: (reason: string) => void) {
  const update = useUpdateMe();
  const [name, setName] = useState(nameOf(me));
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  const cancelled = useRef(false);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), SAID_MS);
    return () => clearTimeout(timer);
  }, [saved]);

  const keep = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    const typed: string = name.trim();
    const nickname: string = typed === nameOf({ ...me, nickname: undefined }) ? '' : typed;
    if (nickname === (me.nickname ?? '')) {
      setProblem(undefined);
      return setName(nameOf(me));
    }

    update.mutate(
      { nickname },
      {
        onSuccess: (after) => {
          // NOTE: what was typed while it was saving stays.
          setName((now) => (now === name ? nameOf({ ...me, nickname: after.nickname }) : now));
          setProblem(undefined);
          setSaved(true);
        },
        onError: (error) => {
          const reason: string = isInvalidRequest(error) ? REFUSED : error.message;
          setProblem(reason);
          onRefused?.(reason);
        },
      },
    );
  };

  const field = {
    value: name,
    maxLength: MAX_NICKNAME,
    placeholder: me.name ?? me.email,
    autoComplete: 'nickname',
    spellCheck: false,
    onChange: (e: { target: { value: string } }) => {
      setName(e.target.value);
      setSaved(false);
      setProblem(undefined);
    },
    onBlur: keep,
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'Escape') {
        cancelled.current = true;
        setName(nameOf(me));
        setProblem(undefined);
      }
      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
    },
  };

  return { field, name, saved, problem };
}
