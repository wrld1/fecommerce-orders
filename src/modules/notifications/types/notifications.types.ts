export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
}

export type EmailSender = (message: EmailMessage) => Promise<void>;

export interface DeliverEmailOptions {
  attemptNumber: number;
  maxAttempts: number;
  sender?: EmailSender;
}

export type EmailDeliveryResult = "sent" | "skipped";
