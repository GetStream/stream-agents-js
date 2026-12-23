import { Assistant } from './assistant';
import { MoonIcon, SunIcon } from './icons';
import type { Theme } from './layout';

/**
 * Under the conversations: who the page talks to the router as, and a light or dark switch. There
 * is no sign-in, so there is nothing to sign out of.
 */
export function Account({
  theme,
  onTheme,
}: {
  theme: Theme;
  onTheme: (theme: Theme) => void;
}) {
  const { id, name } = Assistant.user;
  return (
    <div className="account">
      {/* The person's initial in a circle, as a picture of them would be. */}
      <span aria-hidden className="avatar">
        {name.trim().charAt(0).toUpperCase()}
      </span>
      <div className="account-text">
        <span className="account-name">{name}</span>
        <span className="account-id">{id}</span>
      </div>
      <ThemeSwitch onTheme={onTheme} theme={theme} />
    </div>
  );
}

/** Light or dark, whichever the page is not in. */
function ThemeSwitch({
  theme,
  onTheme,
}: {
  theme: Theme;
  onTheme: (theme: Theme) => void;
}) {
  const label =
    theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button
      aria-label={label}
      className="icon-button"
      onClick={() => onTheme(theme === 'dark' ? 'light' : 'dark')}
      title={label}
      type="button"
    >
      {/* Keyed, so the new icon turns in as the page changes. */}
      <span className="theme-icon" key={theme}>
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </span>
    </button>
  );
}
