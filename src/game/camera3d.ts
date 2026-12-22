import { MathUtils, PerspectiveCamera, Vector3 } from 'three'
import { vec } from './geometry'
import { MAX_CAMERA_DISTANCE } from './settings'
import type { Vec } from './types'

/*
 * Repère 3D : le plan du jeu (x, y) devient le sol (x, z), y monte.
 * Un point du monde (x, y) est donc en (x, 0, y) : le boss au nord (-z).
 * Comme en jeu, la caméra suit toujours le personnage et tourne autour de lui.
 */

export interface CameraOptions {
  /** Cap en radians : 0 = tournée vers Ula'tek (nord), positif = vers la gauche */
  yaw: number
  /** Inclinaison au-dessus de l'horizon, en degrés (90 = vue de dessus) */
  pitch: number
  /** Distance au personnage, en mètres (35 au plus) */
  distance: number
}

export interface ScreenPoint {
  x: number
  y: number
  /** Faux si le point est derrière la caméra */
  inFront: boolean
}

/** Hauteur du point que regarde la caméra : le torse du personnage */
const LOOK_HEIGHT = 1.2

export class CameraRig {
  readonly camera = new PerspectiveCamera(50, 1, 0.5, 2000)
  width = 1
  height = 1
  private readonly tmp = new Vector3()

  setSize(width: number, height: number): void {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
  }

  /**
   * Caméra derrière le personnage selon son cap, inclinée vers le bas, à la distance demandée.
   * `lift` : hauteur du personnage en plein saut, que la caméra suit comme en jeu.
   */
  update(opts: CameraOptions, player: Vec, lift = 0): void {
    const pitch = MathUtils.degToRad(MathUtils.clamp(opts.pitch, 10, 89.9))
    const yaw = opts.yaw
    const distance = MathUtils.clamp(opts.distance, 2, MAX_CAMERA_DISTANCE)
    const back = Math.cos(pitch) * distance
    const cam = this.camera
    cam.position.set(
      player.x + Math.sin(yaw) * back,
      LOOK_HEIGHT + lift + Math.sin(pitch) * distance,
      player.y + Math.cos(yaw) * back,
    )
    cam.rotation.set(-pitch, yaw, 0, 'YXZ')
    cam.updateMatrixWorld()
  }

  /** Point du sol (y = 0) sous un pixel de l'écran. Au-dessus de l'horizon : un point lointain dans cette direction. */
  toGround(sx: number, sy: number): Vec {
    const ndc = this.tmp.set((sx / this.width) * 2 - 1, 1 - (sy / this.height) * 2, 0.5)
    const origin = this.camera.position
    const dir = ndc.unproject(this.camera).sub(origin).normalize()
    if (dir.y < -1e-4) {
      const t = -origin.y / dir.y
      return vec(origin.x + dir.x * t, origin.z + dir.z * t)
    }
    const flat = Math.hypot(dir.x, dir.z) || 1
    return vec(origin.x + (dir.x / flat) * 300, origin.z + (dir.z / flat) * 300)
  }

  toScreen(p: Vec, height = 0): ScreenPoint {
    const v = this.tmp.set(p.x, height, p.y).project(this.camera)
    return {
      x: ((v.x + 1) / 2) * this.width,
      y: ((1 - v.y) / 2) * this.height,
      inFront: v.z < 1,
    }
  }
}
