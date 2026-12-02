CREATE TABLE IF NOT EXISTS `tasks` (
  `id` int AUTO_INCREMENT NOT NULL,
  `title` varchar(200) NOT NULL,
  `invoice_no` varchar(40) NOT NULL DEFAULT '',
  `customer_name` varchar(160) NOT NULL DEFAULT '',
  `phone` varchar(30) NOT NULL DEFAULT '',
  `assigned_to` varchar(120) NOT NULL DEFAULT '',
  `due_date` date NOT NULL,
  `priority` varchar(20) NOT NULL DEFAULT 'Normal',
  `status` varchar(20) NOT NULL DEFAULT 'Pending',
  `notes` varchar(400) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `tasks_id` PRIMARY KEY(`id`)
);
CREATE INDEX `tasks_status_idx` ON `tasks` (`status`);

CREATE TABLE IF NOT EXISTS `cash_accounts` (
  `id` int AUTO_INCREMENT NOT NULL,
  `name` varchar(120) NOT NULL,
  `account_type` varchar(40) NOT NULL DEFAULT 'Banking',
  `description` varchar(200) NOT NULL DEFAULT '',
  `balance` decimal(12,2) NOT NULL DEFAULT 0.00,
  `status` varchar(20) NOT NULL DEFAULT 'Active',
  `created_at` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `cash_accounts_id` PRIMARY KEY(`id`),
  CONSTRAINT `cash_acc_name_uq` UNIQUE(`name`)
);

CREATE TABLE IF NOT EXISTS `cash_transactions` (
  `id` int AUTO_INCREMENT NOT NULL,
  `date` date NOT NULL,
  `type` varchar(30) NOT NULL,
  `account_id` int NOT NULL,
  `to_account_id` int,
  `amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `reference` varchar(120) NOT NULL DEFAULT '',
  `note` varchar(300) NOT NULL DEFAULT '',
  `created_by` varchar(80) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `cash_transactions_id` PRIMARY KEY(`id`)
);
CREATE INDEX `cash_tx_date_idx` ON `cash_transactions` (`date`);
CREATE INDEX `cash_tx_acc_idx` ON `cash_transactions` (`account_id`);

CREATE TABLE IF NOT EXISTS `message_templates` (
  `id` int AUTO_INCREMENT NOT NULL,
  `name` varchar(120) NOT NULL,
  `channel` varchar(20) NOT NULL DEFAULT 'SMS',
  `body` text NOT NULL,
  `is_active` int NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `message_templates_id` PRIMARY KEY(`id`),
  CONSTRAINT `msg_tpl_name_uq` UNIQUE(`name`)
);

CREATE TABLE IF NOT EXISTS `sms_logs` (
  `id` int AUTO_INCREMENT NOT NULL,
  `date` date NOT NULL,
  `template_name` varchar(120) NOT NULL DEFAULT '',
  `recipient_count` int NOT NULL DEFAULT 0,
  `message` text NOT NULL,
  `status` varchar(40) NOT NULL DEFAULT 'Sent',
  `created_by` varchar(80) NOT NULL DEFAULT '',
  `created_at` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `sms_logs_id` PRIMARY KEY(`id`)
);
CREATE INDEX `sms_log_date_idx` ON `sms_logs` (`date`);
