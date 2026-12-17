export enum BillerProtocol {
  REST_JSON = 'REST_JSON',
  SOAP_XML = 'SOAP_XML',
  ASYNC_REST = 'ASYNC_REST',
  BATCH_CSV = 'BATCH_CSV',
}

export enum BillerStatus {
  ACTIVE = 'ACTIVE',
  DISABLED = 'DISABLED',
}

export enum BillerServiceType {
  ELECTRICITY = 'ELECTRICITY',
  WATER = 'WATER',
  MOBILE = 'MOBILE',
  INTERNET = 'INTERNET',
}
