export function activationPasswordErrors(password: string, confirmation: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (Array.from(password).length < 10)
    errors.password = "Use at least 10 characters.";
  if (new TextEncoder().encode(password).length > 72)
    errors.password = "This password is too long. Try a shorter one, especially if it includes emoji or accented letters.";
  if (password.includes("\0"))
    errors.password = "Your password contains an unsupported character. Remove it and try again.";
  if (!confirmation)
    errors.confirmation = "Confirm your password.";
  else if (confirmation !== password)
    errors.confirmation = "The passwords do not match.";
  return errors;
}
