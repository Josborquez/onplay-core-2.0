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
CREATE TABLE `PizarraJuego` (
    `id` VARCHAR(191) NOT NULL,
    `nombre` VARCHAR(191) NOT NULL,
    `logoImagenId` VARCHAR(191) NULL,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `orden` INTEGER NOT NULL DEFAULT 0,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PizarraJuego_nombre_key`(`nombre`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PizarraFormato` (
    `id` VARCHAR(191) NOT NULL,
    `juegoId` VARCHAR(191) NOT NULL,
    `nombre` VARCHAR(191) NOT NULL,
    `minutos` INTEGER NULL,
    `aviso` VARCHAR(191) NULL,
    `orden` INTEGER NOT NULL DEFAULT 0,

    INDEX `PizarraFormato_juegoId_orden_idx`(`juegoId`, `orden`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PizarraCronometro` (
    `id` VARCHAR(191) NOT NULL,
    `juegoId` VARCHAR(191) NULL,
    `formatoId` VARCHAR(191) NULL,
    `juegoNombre` VARCHAR(191) NOT NULL,
    `formatoNombre` VARCHAR(191) NOT NULL,
    `aviso` VARCHAR(191) NULL,
    `sinLimite` BOOLEAN NOT NULL DEFAULT false,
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
CREATE TABLE `PizarraEscena` (
    `id` VARCHAR(191) NOT NULL,
    `nombre` VARCHAR(191) NOT NULL,
    `bloques` JSON NOT NULL,
    `orden` INTEGER NOT NULL DEFAULT 0,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizadoEn` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PizarraPantalla` (
    `id` VARCHAR(191) NOT NULL,
    `clave` VARCHAR(191) NOT NULL,
    `nombre` VARCHAR(191) NOT NULL,
    `escenaId` VARCHAR(191) NULL,
    `actualizadoEn` DATETIME(3) NOT NULL,

    UNIQUE INDEX `PizarraPantalla_clave_key`(`clave`),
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
CREATE TABLE `PizarraAviso` (
    `id` VARCHAR(191) NOT NULL,
    `texto` TEXT NOT NULL,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `orden` INTEGER NOT NULL DEFAULT 0,
    `desde` VARCHAR(191) NULL,
    `hasta` VARCHAR(191) NULL,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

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
CREATE TABLE `PizarraAjustes` (
    `id` VARCHAR(191) NOT NULL,
    `datos` JSON NOT NULL,
    `actualizadoEn` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PizarraJuego` ADD CONSTRAINT `PizarraJuego_logoImagenId_fkey` FOREIGN KEY (`logoImagenId`) REFERENCES `PizarraImagen`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PizarraFormato` ADD CONSTRAINT `PizarraFormato_juegoId_fkey` FOREIGN KEY (`juegoId`) REFERENCES `PizarraJuego`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PizarraCronometro` ADD CONSTRAINT `PizarraCronometro_juegoId_fkey` FOREIGN KEY (`juegoId`) REFERENCES `PizarraJuego`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PizarraCronometro` ADD CONSTRAINT `PizarraCronometro_formatoId_fkey` FOREIGN KEY (`formatoId`) REFERENCES `PizarraFormato`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PizarraPantalla` ADD CONSTRAINT `PizarraPantalla_escenaId_fkey` FOREIGN KEY (`escenaId`) REFERENCES `PizarraEscena`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PizarraDiapositiva` ADD CONSTRAINT `PizarraDiapositiva_imagenId_fkey` FOREIGN KEY (`imagenId`) REFERENCES `PizarraImagen`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
