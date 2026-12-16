export interface BillerCommand<TResult = void> {
  readonly commandId: string;
  readonly scheduledAt: Date;
  execute(): Promise<TResult>;
}
