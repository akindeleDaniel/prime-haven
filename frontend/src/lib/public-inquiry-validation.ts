export type InquiryType = "GENERAL" | "VIEWING_REQUEST";

export type InquiryValues = {
  name: string;
  phone: string;
  email: string;
  message: string;
  preferredViewingDate: string;
  preferredViewingTimeSlot: string;
  consent: boolean;
  website: string;
};

export type InquiryField = Exclude<keyof InquiryValues, "website">;

export function inquiryConfirmation(type: InquiryType, hasProperty: boolean) {
  if (type === "VIEWING_REQUEST")
    return {
      heading: "Viewing request received",
      message: "Thank you. Your request has been saved. The agent will contact you to discuss a suitable time.",
      caveat: "A viewing request is not a confirmed appointment.",
    };
  return {
    heading: "Inquiry received",
    message: hasProperty
      ? "Thank you. Your inquiry has been saved. The agent can follow up using the details you provided."
      : "Thank you. Your message has been saved. Our team can follow up using the details you provided.",
    caveat: null,
  };
}

export function viewingDates(now = new Date()) {
  const today = new Date(now.getTime() + 3600000).toISOString().slice(0, 10);
  return {
    min: new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10),
    max: new Date(Date.parse(today) + 60 * 86400000).toISOString().slice(0, 10),
  };
}

function validPhone(value: string) {
  if (!/^[+\d ()-]{1,40}$/.test(value))
    return false;
  let digits = value.replace(/[ ()-]/g, "");
  if (/^0[789]\d{9}$/.test(digits))
    digits = "+234" + digits.slice(1);
  else if (/^234[789]\d{9}$/.test(digits))
    digits = "+" + digits;
  else if (digits.startsWith("00"))
    digits = "+" + digits.slice(2);
  return /^\+[1-9]\d{7,14}$/.test(digits);
}

export function validateInquiry(values: InquiryValues, type: InquiryType, hasProperty: boolean, now = new Date()) {
  const errors: Partial<Record<InquiryField, string>> = {};
  if (!values.name.trim() || values.name.trim().length > 120 || /[\r\n\t]/.test(values.name))
    errors.name = "Enter your name on one line, up to 120 characters.";
  if (!validPhone(values.phone))
    errors.phone = "Enter a valid phone number, for example 08012345678 or +2348012345678.";
  if (values.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
    errors.email = "Enter a valid email address.";
  if (values.message.trim().length < 10 || values.message.trim().length > 1000)
    errors.message = "Enter a message of 10–1,000 characters.";
  if (!values.consent)
    errors.consent = "Consent is required to send your inquiry.";

  if (type === "VIEWING_REQUEST") {
    const dates = viewingDates(now);
    const date = values.preferredViewingDate;
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
      && Number.isFinite(Date.parse(date))
      && new Date(date).toISOString().slice(0, 10) === date;
    if (!hasProperty || !validDate || date < dates.min || date > dates.max)
      errors.preferredViewingDate = "Choose a valid date within the next 60 days.";
    if (!["Morning", "Afternoon", "Evening"].includes(values.preferredViewingTimeSlot))
      errors.preferredViewingTimeSlot = "Choose a preferred time.";
  }
  return errors;
}
