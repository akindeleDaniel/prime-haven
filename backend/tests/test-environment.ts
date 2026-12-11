export function useOrdinaryAdministratorSessions(): () => void {
  const previousOtpEnforcement = process.env.OTP_ADMIN_ENFORCED;
  const previousEmailDelivery = process.env.EMAIL_ENABLED;

  // These integration fixtures create ordinary sessions; the dedicated OTP tests override this locally.
  process.env.OTP_ADMIN_ENFORCED = "false";
  process.env.EMAIL_ENABLED = "true";

  return () => {
    if (previousOtpEnforcement === undefined)
      delete process.env.OTP_ADMIN_ENFORCED;
    else
      process.env.OTP_ADMIN_ENFORCED = previousOtpEnforcement;

    if (previousEmailDelivery === undefined)
      delete process.env.EMAIL_ENABLED;
    else
      process.env.EMAIL_ENABLED = previousEmailDelivery;
  };
}
