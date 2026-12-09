import { DataSource } from 'typeorm';

/**
 * TypeORM CLI DataSource used to generate and run schema migrations stored
 * in src/lib/db/migrations/.
 */
export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME ?? 'paylink',
  password: process.env.DB_PASSWORD ?? 'change_me',
  database: process.env.DB_DATABASE ?? 'paylink',
  entities: ['src/app/**/model/*.entity.ts'],
  migrations: ['src/lib/db/migrations/*.ts'],
  synchronize: false,
});
