import type { CatalogServiceType } from "../../biller-catalog/interface/biller-catalog.port";
import type { PaymentStatus } from "../enum/payment-status.enum";

export interface InquiryRequest {
  billerCode: string;
  serviceType: CatalogServiceType;
  billIdentifier: string;
  fields?: Record<string, string>;
}

export interface InquiryResponse {
  billIdentifier: string;
  billAmount: string;
  serviceFee: string;
  totalAmount: string;
  customerName?: string;
  expiresAt?: string;
}

export interface PayRequest extends InquiryRequest {
  /** The bill amount the customer saw in the inquiry, as a decimal string. */
  amount: string;
}

export interface PaymentView {
  paymentReference: string;
  status: PaymentStatus;
  billerCode: string;
  billIdentifier: string;
  billAmount: string;
  serviceFee: string;
  totalAmount: string;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}
