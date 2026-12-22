"""Dynamic INT8 weights for the matrix multiplications of an exported model; convolutions stay float (INT8 there is not faster).

  python quantize_int8.py MODEL_DIR/model.onnx OUT/model-int8.onnx"""
import hashlib, sys
from onnxruntime.quantization import QuantType, quantize_dynamic

src, out = sys.argv[1:3]
quantize_dynamic(src, out, weight_type=QuantType.QInt8, per_channel=False, op_types_to_quantize=["MatMul", "Gemm"])
b = open(out, "rb").read(); print(out, len(b), hashlib.sha256(b).hexdigest())
