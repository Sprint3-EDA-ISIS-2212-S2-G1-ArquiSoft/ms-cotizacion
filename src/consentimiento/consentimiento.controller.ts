import { Controller, Delete, Get } from '@nestjs/common';
import { ConsentimientoService } from './consentimiento.service';

@Controller('consentimientos')
export class ConsentimientoController {
  constructor(private readonly consentimiento: ConsentimientoService) {}

  @Get('metricas')
  metricas() {
    return this.consentimiento.obtenerMetricas();
  }

  @Get('revocados')
  listar() {
    return this.consentimiento.listarRevocados();
  }

  @Delete('revocados')
  limpiar() {
    return this.consentimiento.limpiarParaPruebas();
  }
}
