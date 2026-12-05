"""Dcode: offline experimental online code learning."""
import os

# Tiny matrix multiplications are faster and less CPU-intensive on one BLAS thread.
# Must be set before NumPy is imported, including in the frozen Windows entrypoint.
for _key in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[_key] = "1"

__version__ = "1.0.0"
