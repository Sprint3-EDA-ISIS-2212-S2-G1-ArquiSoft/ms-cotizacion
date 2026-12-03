/** Contratos en infra-eda/contracts/events/catalogo-eventos.md. */

export const TIPO_CREDITO_ORIGINADO = 'distribucion.CreditoOriginado';
export const TIPO_OFERTA_GENERADA = 'cotizacion.OfertaVidaHipotecarioGenerada';

export interface CreditoOriginadoData {
  originacionId: string;
  socioId: string;
  referenciaCredito: string;
  documento: string;
  montoCredito: number;
  plazoMeses: number;
  aceptaOpenData: boolean;
}

export interface OfertaGeneradaData {
  ofertaId: string;
  originacionId: string;
  socioId: string;
  primaMensual: string;
  sumaAsegurada: string;
  score: number;
  origenScore: 'OPEN_DATA' | 'CACHE' | 'DEFECTO';
  perfilDegradado: boolean;
  originadaEn: string;
  generadaEn: string;
}
