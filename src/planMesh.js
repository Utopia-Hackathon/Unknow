import * as THREE from 'three';

const boxGeometry = new THREE.BoxGeometry(1, 1, 1);

/** 批量绘制同材质盒形构件；尺寸和坐标均为世界米制。 */
export function addBoxes(group, kind, material, boxes) {
  if (!boxes.length) return;
  const mesh = new THREE.InstancedMesh(boxGeometry, material, boxes.length);
  const transform = new THREE.Object3D();
  boxes.forEach(({ center, size, angle = 0 }, index) => {
    transform.position.set(...center);
    transform.scale.set(...size);
    transform.rotation.y = angle;
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.userData.kind = kind;
  if (boxes.some(({ blockId }) => blockId)) {
    mesh.userData.blockIds = boxes.map(({ blockId }) => blockId);
  }
  group.add(mesh);
}
