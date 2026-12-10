// Inquiry uploads and follow-up answers share the office's rate-limit hold.
export const inquiryHoldsUntilMs = new Map<string, number>();

export function farmerInquiryIsHeld(owner: string, now: number): boolean {
  return (inquiryHoldsUntilMs.get(owner) ?? 0) > now;
}

export function holdFarmerInquiryUntil(owner: string, deadline: number): void {
  inquiryHoldsUntilMs.set(owner, Math.max(deadline, inquiryHoldsUntilMs.get(owner) ?? 0));
}
