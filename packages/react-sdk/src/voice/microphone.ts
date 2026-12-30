// Some browsers go on saying `prompt` for a microphone that was allowed only for now.
let isAllowedOnThisPage = false;

/** For the tests: the page as if it had just loaded. */
export const forgetMicrophone = () => {
  isAllowedOnThisPage = false;
};

/**
 * Whether the browser would ask the person for the microphone: not once they decided, nor where the
 * browser has none to give or can't say.
 */
export const isMicrophoneUndecided = async (): Promise<boolean> => {
  if (isAllowedOnThisPage || !navigator.mediaDevices?.getUserMedia) {
    return false;
  }
  try {
    const { state } = await navigator.permissions.query({
      name: 'microphone',
    });
    return state === 'prompt';
  } catch {
    return false;
  }
};

/**
 * Has the browser ask for the microphone, and gives it back at once. False when the person said no:
 * one that failed for another reason goes on to the call, which says what is wrong.
 */
export const askForMicrophone = async (): Promise<boolean> => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) {
      track.stop();
    }
    isAllowedOnThisPage = true;
    return true;
  } catch (error) {
    return !(error instanceof DOMException && error.name === 'NotAllowedError');
  }
};
