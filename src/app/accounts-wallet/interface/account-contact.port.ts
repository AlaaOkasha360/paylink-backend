export interface AccountContact {
  accountId: string;
  phone: string;
  locale: 'en' | 'ar';
}

export interface AccountContactPort {
  getContact(accountId: string): Promise<AccountContact>;
}
