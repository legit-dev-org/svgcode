import type { Point } from "./Point.ts";
import { XMLNode } from "./XMLParser.ts";

export type Transform =
    | { type: 'translate'; tx: number; ty?: number }
    | { type: 'scale'; sx: number; sy?: number }
    | { type: 'rotate'; angleInDegrees: number; cx?: number; cy?: number }
    | { type: 'skewX'; angleInDegrees: number }
    | { type: 'skewY'; angleInDegrees: number }
    | { type: 'matrix'; a: number; b: number; c: number; d: number; e: number; f: number };

/**
 * Represents a 2D affine transformation matrix:
 * | a  c  e |
 * | b  d  f |
 * | 0  0  1 |
 */
class Matrix2D {
    public a: number;
    public b: number;
    public c: number;
    public d: number;
    public e: number;
    public f: number;

    constructor(
        a = 1,
        b = 0,
        c = 0,
        d = 1,
        e = 0,
        f = 0
    ) {
        this.a = a;
        this.b = b;
        this.c = c;
        this.d = d;
        this.e = e;
        this.f = f;
    }

    multiply(other: Matrix2D): Matrix2D {
        return new Matrix2D(
            this.a * other.a + this.c * other.b,
            this.b * other.a + this.d * other.b,
            this.a * other.c + this.c * other.d,
            this.b * other.c + this.d * other.d,
            this.a * other.e + this.c * other.f + this.e,
            this.b * other.e + this.d * other.f + this.f
        );
    }

    transformPoint(point: Point): Point {
        return {
            x: this.a * point.x + this.c * point.y + this.e,
            y: this.b * point.x + this.d * point.y + this.f,
        };
    }

    static identity(): Matrix2D {
        return new Matrix2D(1, 0, 0, 1, 0, 0);
    }

    static translate(tx: number, ty = 0): Matrix2D {
        return new Matrix2D(1, 0, 0, 1, tx, ty);
    }

    static scale(sx: number, sy = sx): Matrix2D {
        return new Matrix2D(sx, 0, 0, sy, 0, 0);
    }

    static rotate(angleInDegrees: number, cx = 0, cy = 0): Matrix2D {
        const rad = (angleInDegrees * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        if (cx === 0 && cy === 0) {
            return new Matrix2D(cos, sin, -sin, cos, 0, 0);
        }

        return Matrix2D.translate(cx, cy)
            .multiply(new Matrix2D(cos, sin, -sin, cos, 0, 0))
            .multiply(Matrix2D.translate(-cx, -cy));
    }

    static skewX(angleInDegrees: number): Matrix2D {
        const rad = (angleInDegrees * Math.PI) / 180;
        return new Matrix2D(1, 0, Math.tan(rad), 1, 0, 0);
    }

    static skewY(angleInDegrees: number): Matrix2D {
        const rad = (angleInDegrees * Math.PI) / 180;
        return new Matrix2D(1, Math.tan(rad), 0, 1, 0, 0);
    }
}

/**
 * Class to parse and apply SVG transform attributes to 2D points.
 */
export class SvgTransformParser {
    private combinedMatrix: Matrix2D;

    /**
     * Constructs the transformation pipeline from an SVG transform string, 
     * an array of transform strings, or structured Transform objects.
     */
    constructor(input: string | (string | Transform)[]) {
        const transforms = this.normalizeInput(input);
        this.combinedMatrix = this.buildCombinedMatrix(transforms);
    }

    public static getFromXmlNode(node: XMLNode): SvgTransformParser {
        const transforms = new Array<string>();
        let checkNode: XMLNode | undefined = node;
        while (checkNode !== undefined) {
            if (checkNode.attributes["transform"] !== undefined) {
                transforms.push(checkNode.attributes["transform"]);
            }
            checkNode = checkNode.parent;
        }

        if (transforms.length > 0) {
            return new SvgTransformParser(transforms.reverse());
        } else {
            // return a no-op transformer
            return new SvgTransformParser([{
                type: "scale",
                sx: 1,
                sy: 1
            }]);
        }
    }

    /**
     * Parses SVG transform attribute strings into `Transform` objects.
     * Matches functions like: translate(10, 20), rotate(90,321.309,234.95), scale(2), etc.
     */
    public static parseTransformString(transformStr: string): Transform[] {
        const transforms: Transform[] = [];

        // Regex matches transformName(...) pattern
        const transformRegex = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
        let match: RegExpExecArray | null;

        while ((match = transformRegex.exec(transformStr)) !== null) {
            const type = match[1].trim();
            // Split parameters by commas or whitespace
            const args = match[2]
                .trim()
                .split(/[\s,]+/)
                .filter((val) => val.length > 0)
                .map(Number);

            switch (type) {
                case 'translate':
                    if (args.length >= 1) {
                        transforms.push({ type: 'translate', tx: args[0], ty: args[1] ?? 0 });
                    }
                    break;

                case 'scale':
                    if (args.length >= 1) {
                        transforms.push({ type: 'scale', sx: args[0], sy: args[1] ?? args[0] });
                    }
                    break;

                case 'rotate':
                    if (args.length >= 1) {
                        transforms.push({
                            type: 'rotate',
                            angleInDegrees: args[0],
                            cx: args[1] ?? 0,
                            cy: args[2] ?? 0,
                        });
                    }
                    break;

                case 'skewX':
                    if (args.length >= 1) {
                        transforms.push({ type: 'skewX', angleInDegrees: args[0] });
                    }
                    break;

                case 'skewY':
                    if (args.length >= 1) {
                        transforms.push({ type: 'skewY', angleInDegrees: args[0] });
                    }
                    break;

                case 'matrix':
                    if (args.length === 6) {
                        transforms.push({
                            type: 'matrix',
                            a: args[0],
                            b: args[1],
                            c: args[2],
                            d: args[3],
                            e: args[4],
                            f: args[5],
                        });
                    }
                    break;

                default:
                    console.warn(`Unknown or unsupported SVG transform function: "${type}"`);
                    break;
            }
        }

        return transforms;
    }

    private normalizeInput(input: string | (string | Transform)[]): Transform[] {
        if (typeof input === 'string') {
            return SvgTransformParser.parseTransformString(input);
        }

        const result: Transform[] = [];
        for (const item of input) {
            if (typeof item === 'string') {
                result.push(...SvgTransformParser.parseTransformString(item));
            } else {
                result.push(item);
            }
        }
        return result;
    }

    private buildCombinedMatrix(transforms: Transform[]): Matrix2D {
        return transforms.reduce((acc, transform) => {
            let nextMatrix: Matrix2D;

            switch (transform.type) {
                case 'translate':
                    nextMatrix = Matrix2D.translate(transform.tx, transform.ty);
                    break;
                case 'scale':
                    nextMatrix = Matrix2D.scale(transform.sx, transform.sy);
                    break;
                case 'rotate':
                    nextMatrix = Matrix2D.rotate(transform.angleInDegrees, transform.cx, transform.cy);
                    break;
                case 'skewX':
                    nextMatrix = Matrix2D.skewX(transform.angleInDegrees);
                    break;
                case 'skewY':
                    nextMatrix = Matrix2D.skewY(transform.angleInDegrees);
                    break;
                case 'matrix':
                    nextMatrix = new Matrix2D(
                        transform.a,
                        transform.b,
                        transform.c,
                        transform.d,
                        transform.e,
                        transform.f
                    );
                    break;
            }

            return acc.multiply(nextMatrix);
        }, Matrix2D.identity());
    }

    /**
     * Applies the sequence of transformations to a source point.
     */
    public transformPoint(point: Point): Point {
        return this.combinedMatrix.transformPoint(point);
    }

    /**
     * Helper method to transform (x, y) direct values.
     */
    public transform(x: number, y: number): Point {
        return this.transformPoint({ x, y });
    }

    /**
     * Returns the composite matrix numbers [a, b, c, d, e, f].
     */
    public getMatrix(): { a: number; b: number; c: number; d: number; e: number; f: number } {
        const { a, b, c, d, e, f } = this.combinedMatrix;
        return { a, b, c, d, e, f };
    }
}