import { LocalSearchIndexClient } from '../client';
import { FuzzySearchWrapper } from '../fuzzy-search-wrapper';
import type { SearchIndex } from '../types';

type QueryArgs = Parameters<SearchIndex['QUERY']>;

const createMockIndex = (dictionary: string[]) => {
  const QUERY = { mock: { calls: [] as QueryArgs[] } };
  const searchIndex: SearchIndex = {
    PUT: async () => {},
    DELETE: async () => {},
    QUERY: async (...args: QueryArgs) => {
      QUERY.mock.calls.push(args);
      return { RESULT: [], RESULT_LENGTH: 0 };
    },
    DICTIONARY: async () => dictionary,
  };
  return { searchIndex, QUERY };
};

const FUZZY_DICTIONARY = ['react', 'reacts', 'native', 'natively', 'rule'];
const NO_MATCH_DICTIONARY = ['zebra'];

const spyOnExpansion = (wrapper: FuzzySearchWrapper) => {
  const expandQueryCalls: string[] = [];
  const findSimilarCalls: string[] = [];
  const expandQuery = wrapper.expandQuery.bind(wrapper);
  const findSimilar = wrapper.findSimilar.bind(wrapper);
  wrapper.expandQuery = (query, options) => {
    expandQueryCalls.push(query);
    return expandQuery(query, options);
  };
  wrapper.findSimilar = (query, field, options) => {
    findSimilarCalls.push(query);
    return findSimilar(query, field, options);
  };
  return { expandQueryCalls, findSimilarCalls };
};

const expectNeverExpanded = (
  spies: ReturnType<typeof spyOnExpansion>,
  token: string
) => {
  expect(spies.expandQueryCalls.length).toBeGreaterThan(0);
  for (const query of spies.expandQueryCalls) {
    expect(query).not.toContain(token);
  }
  for (const term of spies.findSimilarCalls) {
    expect(term).not.toContain(token);
  }
};

describe('FuzzySearchWrapper.query filter option', () => {
  it('appends filter after the fuzzy-expanded groups for "react native"', async () => {
    const { searchIndex, QUERY } = createMockIndex(FUZZY_DICTIONARY);
    const wrapper = new FuzzySearchWrapper(searchIndex);
    const spies = spyOnExpansion(wrapper);

    await wrapper.query('react native', { filter: ['_collection:rule'] });

    expect(QUERY.mock.calls).toHaveLength(1);
    const [query] = QUERY.mock.calls[0];
    expect(query).toEqual({
      AND: [
        { OR: expect.arrayContaining(['react', 'reacts']) },
        { OR: expect.arrayContaining(['native', 'natively']) },
        '_collection:rule',
      ],
    });
    expectNeverExpanded(spies, '_collection');
  });

  it('keeps the expanded user groups identical to the unfiltered query', async () => {
    const { searchIndex, QUERY } = createMockIndex(FUZZY_DICTIONARY);
    const wrapper = new FuzzySearchWrapper(searchIndex);

    await wrapper.query('react native');
    await wrapper.query('react native', { filter: ['_collection:rule'] });

    const [unfiltered] = QUERY.mock.calls[0];
    const [filtered] = QUERY.mock.calls[1];
    expect(filtered).toEqual({
      AND: [...(unfiltered as { AND: unknown[] }).AND, '_collection:rule'],
    });
  });

  it('appends filter on the no-expansion fast path', async () => {
    const { searchIndex, QUERY } = createMockIndex(NO_MATCH_DICTIONARY);
    const wrapper = new FuzzySearchWrapper(searchIndex);
    const spies = spyOnExpansion(wrapper);

    await wrapper.query('react native', { filter: ['_collection:rule'] });

    expect(QUERY.mock.calls[0][0]).toEqual({
      AND: ['react', 'native', '_collection:rule'],
    });
    expectNeverExpanded(spies, '_collection');
  });

  it('wraps a single expanded term in AND alongside the filter', async () => {
    const { searchIndex, QUERY } = createMockIndex(FUZZY_DICTIONARY);
    const wrapper = new FuzzySearchWrapper(searchIndex);
    const spies = spyOnExpansion(wrapper);

    await wrapper.query('react', { filter: ['_collection:rule'] });

    const [query] = QUERY.mock.calls[0];
    expect(query).toEqual({
      AND: [
        { OR: expect.arrayContaining(['react', 'reacts']) },
        '_collection:rule',
      ],
    });
    expectNeverExpanded(spies, '_collection');
  });

  it('passes { OR: [...] } filter entries through verbatim', async () => {
    const { searchIndex, QUERY } = createMockIndex(FUZZY_DICTIONARY);
    const wrapper = new FuzzySearchWrapper(searchIndex);
    const spies = spyOnExpansion(wrapper);
    const orFilter = { OR: ['_collection:rule', '_collection:post'] };

    await wrapper.query('react native', {
      filter: [orFilter, '_template:default'],
    });

    const [query] = QUERY.mock.calls[0] as [{ AND: unknown[] }, unknown];
    expect(query.AND.slice(-2)).toEqual([orFilter, '_template:default']);
    expectNeverExpanded(spies, '_collection');
    expectNeverExpanded(spies, '_template');
  });

  it.each([
    ['fuzzy expansion, multi-term', FUZZY_DICTIONARY, 'react native'],
    ['fuzzy expansion, single term', FUZZY_DICTIONARY, 'react'],
    ['no expansion', NO_MATCH_DICTIONARY, 'react native'],
  ])(
    'issues an unchanged QUERY call when filter is absent or empty (%s)',
    async (_label, dictionary, userQuery) => {
      const { searchIndex, QUERY } = createMockIndex(dictionary);
      const wrapper = new FuzzySearchWrapper(searchIndex);
      const options = { limit: 5 };

      await wrapper.query(userQuery, options);
      await wrapper.query(userQuery, { ...options, filter: [] });
      await wrapper.query(userQuery, { ...options, filter: undefined });

      expect(QUERY.mock.calls[0]).toMatchSnapshot();
      expect(QUERY.mock.calls[1]).toEqual(QUERY.mock.calls[0]);
      expect(QUERY.mock.calls[2]).toEqual(QUERY.mock.calls[0]);
    }
  );
});

describe('FuzzySearchWrapper.query filter integration', () => {
  let client: LocalSearchIndexClient;

  beforeEach(async () => {
    client = new LocalSearchIndexClient({ stopwordLanguages: ['eng'] });
    await client.onStartIndexing();
    await client.put([
      { _id: 'rule-1', _collection: 'rule', title: 'React Native rule one' },
      { _id: 'rule-2', _collection: 'rule', title: 'React Native rule two' },
      { _id: 'rule-3', _collection: 'rule', title: 'React Native rule three' },
      { _id: 'post-1', _collection: 'post', title: 'React Native post one' },
      { _id: 'post-2', _collection: 'post', title: 'React Native post two' },
    ]);
  });

  it('restricts fuzzy results to the filtered collection', async () => {
    const wrapper = client.fuzzySearchWrapper as FuzzySearchWrapper;

    const unfiltered = await wrapper.query('raect native', { limit: 10 });
    const filtered = await wrapper.query('raect native', {
      limit: 10,
      filter: ['_collection:rule'],
    });

    expect(unfiltered.total).toBe(5);
    expect(filtered.total).toBe(3);
    expect(filtered.results.map((r) => r._id).sort()).toEqual([
      'rule-1',
      'rule-2',
      'rule-3',
    ]);
  });

  it('reports pagination totals and cursors for the filtered set', async () => {
    const wrapper = client.fuzzySearchWrapper as FuzzySearchWrapper;

    const page1 = await wrapper.query('react native', {
      limit: 2,
      filter: ['_collection:rule'],
    });
    expect(page1.total).toBe(3);
    expect(page1.results).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await wrapper.query('react native', {
      limit: 2,
      cursor: page1.nextCursor as string,
      filter: ['_collection:rule'],
    });
    expect(page2.total).toBe(3);
    expect(page2.results).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
    expect(
      [...page1.results, ...page2.results].map((r) => r._id).sort()
    ).toEqual(['rule-1', 'rule-2', 'rule-3']);
  });
});
