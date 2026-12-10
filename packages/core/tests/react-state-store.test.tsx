import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { StateStore } from '@stream-io/state-store';
import { renderToString } from 'react-dom/server';

import { useStateStore } from '../src/react.js';
import { mounted } from './mounted.js';

type Fares = { from: string; to: string; prices: number[] };

const route = ({ from, to }: Fares) => ({ from, to });

describe('useStateStore', () => {
  it('answers the whole state without a selector, and renders again on every change', async () => {
    const store = new StateStore<Fares>({ from: 'SKP', to: 'AMS', prices: [] });
    let renders = 0;
    const Whole = () => {
      renders += 1;
      const { from, prices } = useStateStore(store);
      return (
        <p>
          {from}:{prices.length}
        </p>
      );
    };
    const view = mounted(<Whole />);
    try {
      assert.equal(view.html(), '<p>SKP:0</p>');
      store.partialNext({ prices: [120] });
      await view.settle(() => view.html() === '<p>SKP:1</p>');
      assert.equal(renders, 2);
    } finally {
      await view.unmount();
    }
  });

  it('renders again only when the selection changes, keeping an equal one as it was', async () => {
    const store = new StateStore<Fares>({ from: 'SKP', to: 'AMS', prices: [] });
    const seen: ReturnType<typeof route>[] = [];
    const Route = () => {
      const selected = useStateStore(store, route);
      seen.push(selected);
      return (
        <p>
          {selected.from}-{selected.to}
        </p>
      );
    };
    const view = mounted(<Route />);
    try {
      store.partialNext({ prices: [99] });
      store.partialNext({ prices: [99, 101] });
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(seen.length, 1);

      store.partialNext({ to: 'LHR' });
      await view.settle(() => view.html() === '<p>SKP-LHR</p>');
      assert.equal(seen.length, 2);
      assert.notEqual(seen[0], seen[1]);
    } finally {
      await view.unmount();
    }
  });

  it('answers undefined while there is no store, then follows the one it is given', async () => {
    const store = new StateStore<Fares>({ from: 'SKP', to: 'AMS', prices: [] });
    const Maybe = ({ of }: { of: StateStore<Fares> | undefined }) => (
      <p>{useStateStore(of, route)?.to ?? 'none'}</p>
    );
    const view = mounted(<Maybe of={undefined} />);
    try {
      assert.equal(view.html(), '<p>none</p>');
      view.render(<Maybe of={store} />);
      assert.equal(view.html(), '<p>AMS</p>');
      store.partialNext({ to: 'CDG' });
      await view.settle(() => view.html() === '<p>CDG</p>');
    } finally {
      await view.unmount();
    }
  });

  it('follows a new selector it is handed', async () => {
    const store = new StateStore<Fares>({ from: 'SKP', to: 'AMS', prices: [] });
    const toOnly = ({ to }: Fares) => ({ to });
    const fromOnly = ({ from }: Fares) => ({ from });
    const Picked = ({
      pick,
    }: {
      pick: (fares: Fares) => Record<string, string>;
    }) => <p>{Object.values(useStateStore(store, pick)).join()}</p>;
    const view = mounted(<Picked pick={toOnly} />);
    try {
      assert.equal(view.html(), '<p>AMS</p>');
      view.render(<Picked pick={fromOnly} />);
      assert.equal(view.html(), '<p>SKP</p>');
    } finally {
      await view.unmount();
    }
  });

  it('renders on the server, from the state as it is', () => {
    const store = new StateStore<Fares>({ from: 'SKP', to: 'AMS', prices: [] });
    const Route = () => <p>{useStateStore(store, route).to}</p>;

    assert.equal(renderToString(<Route />), '<p>AMS</p>');
  });
});
