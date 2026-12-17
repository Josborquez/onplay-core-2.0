-- CreateTable
CREATE TABLE `PizarraImagen` (
    `id` VARCHAR(191) NOT NULL,
    `tipoMime` VARCHAR(191) NOT NULL,
    `datos` MEDIUMBLOB NOT NULL,
    `bytes` INTEGER NOT NULL,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PizarraDiapositiva` (
    `id` VARCHAR(191) NOT NULL,
    `tipo` ENUM('afiche', 'info', 'calendario') NOT NULL,
    `titulo` VARCHAR(191) NOT NULL,
    `texto` TEXT NULL,
    `imagenId` VARCHAR(191) NULL,
    `duracionSeg` INTEGER NOT NULL DEFAULT 12,
    `orden` INTEGER NOT NULL DEFAULT 0,
    `activa` BOOLEAN NOT NULL DEFAULT true,
    `desde` VARCHAR(191) NULL,
    `hasta` VARCHAR(191) NULL,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizadoEn` DATETIME(3) NOT NULL,

    INDEX `PizarraDiapositiva_activa_orden_idx`(`activa`, `orden`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PizarraActividad` (
    `id` VARCHAR(191) NOT NULL,
    `titulo` VARCHAR(191) NOT NULL,
    `juego` VARCHAR(191) NULL,
    `diaSemana` INTEGER NULL,
    `fecha` VARCHAR(191) NULL,
    `hora` VARCHAR(191) NOT NULL,
    `activa` BOOLEAN NOT NULL DEFAULT true,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PizarraCronometro` (
    `id` VARCHAR(191) NOT NULL,
    `juego` VARCHAR(191) NOT NULL,
    `titulo` VARCHAR(191) NOT NULL,
    `duracionSeg` INTEGER NOT NULL,
    `estado` ENUM('detenido', 'corriendo', 'pausado') NOT NULL DEFAULT 'detenido',
    `terminaEn` DATETIME(3) NULL,
    `restanteSeg` INTEGER NOT NULL,
    `visible` BOOLEAN NOT NULL DEFAULT true,
    `orden` INTEGER NOT NULL DEFAULT 0,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizadoEn` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PizarraAjustes` (
    `id` VARCHAR(191) NOT NULL,
    `datos` JSON NOT NULL,
    `actualizadoEn` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PizarraDiapositiva` ADD CONSTRAINT `PizarraDiapositiva_imagenId_fkey` FOREIGN KEY (`imagenId`) REFERENCES `PizarraImagen`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

