import config from '../app.json';

it('uses one default scheme and keeps the native sign-in callback registered', () => {
  const { scheme, android, ios } = config.expo;
  expect(scheme).toBe('expochatgptsample');
  const callback = 'io.getstream.expochatgptsample';
  // Expo registers the bundle identifier automatically on iOS.
  expect(ios.bundleIdentifier).toBe(callback);
  expect(android).toMatchObject({
    intentFilters: [
      {
        action: 'VIEW',
        category: expect.arrayContaining(['DEFAULT', 'BROWSABLE']),
        data: { scheme: callback },
      },
    ],
  });
});
