export interface AirlineProfile {
  id: string;
  name: string;
  code: string;
  logoUrl: string | null;
  isActive: boolean;
}

export interface Airport {
  iata: string;
  name: string;
  cityId: string;
  countryCode: string;
  timeZone: string;
}
