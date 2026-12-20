ALTER TABLE `fabric_purchases` ADD COLUMN `supplier_id` int NULL;
ALTER TABLE `fabric_purchases` ADD COLUMN `note` varchar(200) NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS `sku_production_refs` (
  `id` int AUTO_INCREMENT NOT NULL,
  `sku` varchar(60) NOT NULL,
  `fabric_id` int NULL,
  `fabric_per_unit` decimal(12,3) NOT NULL DEFAULT 0.000,
  `print_rate` decimal(12,2) NOT NULL DEFAULT 0.00,
  `sew_unit_cost` decimal(12,2) NOT NULL DEFAULT 0.00,
  `notes` varchar(200) NOT NULL DEFAULT '',
  `updated_at` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `sku_production_refs_id` PRIMARY KEY(`id`),
  CONSTRAINT `sku_prod_ref_uq` UNIQUE(`sku`)
);

CREATE TABLE IF NOT EXISTS `supplier_payments` (
  `id` int AUTO_INCREMENT NOT NULL,
  `date` date NOT NULL,
  `supplier_id` int NOT NULL,
  `amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `method` varchar(40) NOT NULL DEFAULT 'Cash',
  `note` varchar(250) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `supplier_payments_id` PRIMARY KEY(`id`)
);
CREATE INDEX `sup_pay_sup_idx` ON `supplier_payments` (`supplier_id`);
CREATE INDEX `sup_pay_date_idx` ON `supplier_payments` (`date`);
