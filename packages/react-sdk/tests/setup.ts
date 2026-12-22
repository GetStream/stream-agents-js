import { afterEach } from 'vitest';

import { cleanup } from './render.js';

afterEach(cleanup);

// happy-dom reports an animation that is canceled as an unhandled rejection, which no browser does.
if (typeof Element !== 'undefined') {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...options) {
    const animation = animate.apply(this, options);
    animation.finished.catch(() => undefined);
    return animation;
  };
}
