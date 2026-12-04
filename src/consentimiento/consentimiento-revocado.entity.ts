import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

@Entity('consentimientos_revocados')
export class ConsentimientoRevocado {
  @PrimaryColumn({ name: 'cliente_id', type: 'uuid' })
  clienteId!: string;

  @Column({ type: 'varchar', nullable: true })
  documento!: string | null;

  @Index('idx_cotiz_cons_event_id', { unique: true })
  @Column({ name: 'ultimo_event_id', type: 'uuid' })
  ultimoEventId!: string;

  @Column({ name: 'version_consentimiento', type: 'int', default: 1 })
  versionConsentimiento!: number;

  @Column({ name: 'revocado_en', type: 'timestamp' })
  revocadoEn!: Date;

  @CreateDateColumn({ name: 'recibido_en' })
  recibidoEn!: Date;
}
