ALTER TABLE `orders` ADD COLUMN `call_count` int NOT NULL DEFAULT 0;
ALTER TABLE `orders` ADD COLUMN `call_status` varchar(30) NOT NULL DEFAULT 'Not Called';

CREATE TABLE IF NOT EXISTS `courier_issues` (
  `id` int AUTO_INCREMENT NOT NULL,
  `order_id` int NOT NULL,
  `invoice_no` varchar(40) NOT NULL DEFAULT '',
  `customer_name` varchar(160) NOT NULL DEFAULT '',
  `phone` varchar(30) NOT NULL DEFAULT '',
  `issue_type` varchar(60) NOT NULL DEFAULT 'Other',
  `note` varchar(400) NOT NULL DEFAULT '',
  `assigned_to` varchar(120) NOT NULL DEFAULT '',
  `status` varchar(20) NOT NULL DEFAULT 'Open',
  `saved_order` int NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT (now()),
  `resolved_at` timestamp NULL,
  CONSTRAINT `courier_issues_id` PRIMARY KEY(`id`)
);
CREATE INDEX `ci_status_idx` ON `courier_issues` (`status`);
CREATE INDEX `ci_order_idx` ON `courier_issues` (`order_id`);
