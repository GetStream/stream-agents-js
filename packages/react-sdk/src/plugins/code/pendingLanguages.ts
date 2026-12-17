// The languages an app adds with `aiCodePlugin({ languages })`, kept here until the highlighter
// loads, the first time a reply shows code: this module stays out of that chunk, so adding them
// loads nothing.
let register: ((languages: readonly unknown[]) => void) | undefined;
const waiting: unknown[] = [];

/** Adds languages to those code is highlighted in, now or once the highlighter loads. */
export const addLanguages = (languages: readonly unknown[]) => {
  if (register) {
    register(languages);
  } else {
    waiting.push(...languages);
  }
};

/** For the highlighter, as it loads: registers what was added so far, and what is added later. */
export const takeLanguages = (
  registerLanguages: (languages: readonly unknown[]) => void,
) => {
  register = registerLanguages;
  registerLanguages(waiting.splice(0));
};
