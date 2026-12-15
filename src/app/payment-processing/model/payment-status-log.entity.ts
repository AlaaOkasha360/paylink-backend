import { Column, Entity, Generated, PrimaryGeneratedColumn } from 'typeorm';
import { PaymentStatus } from '../enum/payment-status.enum';

@Entity('payment_status_logs')
export class PaymentStatusLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Insertion order. Two changes can happen in the same millisecond. */
  @Column({ type: 'bigint' })
  @Generated('increment')
  seq: string;

  @Column({ name: 'payment_id', type: 'uuid' })
  paymentId: string;

  @Column({ name: 'from_status', type: 'varchar', nullable: true })
  fromStatus: PaymentStatus | null;

  @Column({ name: 'to_status', type: 'varchar' })
  toStatus: PaymentStatus;

  /** Who caused the change: SYSTEM, CALLBACK, RETRY or SETTLEMENT. */
  @Column({ name: 'trigger_event', type: 'varchar' })
  triggerEvent: string;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
