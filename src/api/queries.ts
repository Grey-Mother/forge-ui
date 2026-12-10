import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { toast } from '../lib/toast';
import { withPipeline } from '../lib/pipeline';
import * as api from './index';
import type { Doc } from './index';
import type { CollectionName, Collections, StoredTicket } from './types';

type Item<K extends CollectionName> = Collections[K];

export function useList<K extends CollectionName>(name: K): Item<K>[] {
  return useSuspenseQuery({ queryKey: [name], queryFn: () => api.list(name) }).data;
}

// A ticket's pipeline fields come from the API; until it answers, guess them for the optimistic row.
const shape = <K extends CollectionName>(name: K, doc: Doc<K>): Item<K> =>
  (name === 'tickets' ? withPipeline(doc as StoredTicket) : doc) as Item<K>;

/** A mutation that shows its result at once and rolls back if the write fails. */
function useOptimistic<K extends CollectionName, V>(
  name: K,
  write: (vars: V) => Promise<void>,
  apply: (list: Item<K>[], vars: V) => Item<K>[],
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: write,
    onMutate: async (vars: V) => {
      await qc.cancelQueries({ queryKey: [name] });
      const previous = qc.getQueryData<Item<K>[]>([name]);
      qc.setQueryData<Item<K>[]>([name], (list = []) => apply(list, vars));
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context) qc.setQueryData([name], context.previous);
      toast("That change didn't save. Try again.");
    },
    onSettled: () => qc.invalidateQueries({ queryKey: [name] }),
  });
}

/** Create a document, or replace the one with the same id. */
export function useSave<K extends CollectionName>(name: K) {
  return useOptimistic<K, Doc<K>>(
    name,
    (doc) => api.save(name, doc),
    (list, doc) => {
      const item = shape(name, doc);
      return list.some((d) => d.id === doc.id)
        ? list.map((d) => (d.id === doc.id ? item : d))
        : [...list, item];
    },
  );
}

export function useUpdate<K extends CollectionName>(name: K) {
  return useOptimistic<K, { id: string; patch: Partial<Doc<K>> }>(
    name,
    ({ id, patch }) => api.update(name, id, patch),
    (list, { id, patch }) =>
      list.map((d) => (d.id === id ? shape(name, { ...d, ...patch } as Doc<K>) : d)),
  );
}

export function useRemove<K extends CollectionName>(name: K) {
  return useOptimistic<K, string>(
    name,
    (id) => api.remove(name, id),
    (list, id) => list.filter((d) => d.id !== id),
  );
}

export function useResetData() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.resetData, onSuccess: () => qc.invalidateQueries() });
}

export function useSeedInfo() {
  return useSuspenseQuery({ queryKey: ['seedInfo'], queryFn: api.seedInfo, staleTime: Infinity })
    .data;
}
